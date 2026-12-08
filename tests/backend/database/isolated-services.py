"""Launch the existing Bun suite on three disposable services without external networking."""
import base64
import hashlib
import hmac
import json
import runpy
import argparse
import os
from pathlib import Path
import re
import secrets
import socket
import socketserver
import signal
import stat
import subprocess as sp
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parents[3]
CLI = ["docker", "--context", "desktop-linux" if os.name == "nt" else "default"]
DOCKER_ENV = {name: value for name, value in os.environ.items()
              if not name.upper().startswith(("DOCKER_", "CONTAINER_"))}
IMAGES = {"": "postgres:17.11", "-auth": "supabase/gotrue:v2.197.0", "-rest": "postgrest/postgrest:v16.5"}

def docker(*args, stdin=None):
    p=sp.run(CLI+list(args),input=stdin,capture_output=True,timeout=60,env=DOCKER_ENV)
    if p.returncode:
        raise RuntimeError("Docker "+args[0]+" failed")  # never log environment or connection strings
    return p.stdout.decode().strip()

def endpoint():
    host = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    if os.name == "nt":
        valid = host == "npipe:////./pipe/dockerDesktopLinuxEngine"
    else:
        # The same disposable harness runs on Linux only with the standard root-owned local socket.
        try:
            socket_info = Path("/var/run/docker.sock").lstat()
            valid = (os.name == "posix" and host == "unix:///var/run/docker.sock"
                     and stat.S_ISSOCK(socket_info.st_mode) and socket_info.st_uid == 0)
        except OSError:
            valid = False
    if not __debug__ or not valid or docker("info", "--format", "{{.OSType}}") != "linux":
        raise RuntimeError("Verified LOCAL Linux Docker and enabled fixture assertions required")

def cleanup(tag,active=False):
    endpoint()
    if not re.fullmatch("atlas-2b-[0-9a-f]{32}",tag):raise ValueError("Invalid test identity")
    for suffix in ["-rest","-auth",""]:
        name=tag+suffix
        ids=docker("ps","-aq","--no-trunc","--filter","name=^/"+name+"$").splitlines()
        if not ids:continue
        ident,=ids
        row=docker("inspect","--format",'{{.Name}} {{index .Config.Labels "atlas.test"}} {{.Image}} {{json .Mounts}} {{.State.Status}}',ident).split()
        if row[:4]!=["/"+name,tag,docker("image","inspect","--format","{{.Id}}",IMAGES[suffix]),"[]"]:
            raise RuntimeError("Cleanup ownership mismatch")
        if row[4]=="running":
            if not active:raise RuntimeError("Stopped runs only")
            docker("stop","-t","4",ident)
        docker("rm",ident)
    if docker("ps", "-aq", "--filter", "label=atlas.test="+tag):
        raise RuntimeError("Fixture resources remain after scoped cleanup")
    print("PASS class=services_cleanup", flush=True)

class Relay(socketserver.ThreadingTCPServer):
    # Keep the loopback backlog large enough for the concurrent REST contract checks.
    request_queue_size = socket.SOMAXCONN
    daemon_threads=True

class Forward(socketserver.BaseRequestHandler):
    def handle(self):
        # A server closing an idle keep-alive socket must also close the host relay.
        cmd = (f"exec 3<>/dev/tcp/127.0.0.1/{self.server.target} 4<&0 || exit 1; "
               "cat <&3 & reader=$!; cat <&4 >&3 & writer=$!; "
               'wait -n "$reader" "$writer"; kill "$reader" "$writer" 2>/dev/null || true; wait')
        p=sp.Popen(CLI+["exec","-i",self.server.tag,"bash","-c",cmd],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.DEVNULL,bufsize=0,env=DOCKER_ENV)
        def upload():
            try:
                while chunk:=self.request.recv(65536):p.stdin.write(chunk)
            except OSError:pass
            finally:
                try:p.stdin.close()
                except OSError:pass
        threading.Thread(target=upload,daemon=True).start()
        try:
            while chunk:=p.stdout.read(65536):self.request.sendall(chunk)
        except OSError:pass
        finally:
            p.stdout.close()
            if p.poll() is None:p.terminate()
            p.wait(timeout=5)

def run(include_restore=True, allocate_ports=False, restore_only=False, plan_conflicts_only=False,
        word_deletion_ledger=None):
    endpoint()
    tag="atlas-2b-"+uuid.uuid4().hex
    print("LOCAL run",tag,flush=True)
    pins={s:docker("image","inspect","--format","{{.Id}}",img) for s,img in IMAGES.items()}
    if any(not re.fullmatch(r"sha256:[0-9a-f]{64}", identity) for identity in pins.values()):
        raise RuntimeError("Existing image identities are unavailable; no downloads permitted")
    print("Fixture images", json.dumps(pins, sort_keys=True), flush=True)
    pw=secrets.token_hex(24);jwt=secrets.token_hex(48)
    servers=[]
    started=[]
    def sql(statement):
        return docker("exec","-i",tag,"psql","-U","supabase_admin","-d","postgres","-XqAt","-v","ON_ERROR_STOP=1",stdin=statement.encode())
    def start(suffix,env,extra=()):
        args=["run","-d","--pull","never","--name",tag+suffix,"--label","atlas.test="+tag,"--network","container:"+tag if suffix else "none"]
        for k,v in env.items():args+=["-e",k+"="+v]
        docker(*args,*extra,pins[suffix])
    def wait(name,probe):
        end=time.monotonic()+50
        while time.monotonic()<end:
            try:probe();return
            except RuntimeError:
                suffix={"GoTrue":"-auth","PostgREST schema cache":"-rest"}.get(name,"")
                if docker("inspect","--format","{{.State.Status}}",tag+suffix)=="exited":
                    proc=sp.run(CLI+["logs","--tail","3",tag+suffix],capture_output=True,text=True,env=DOCKER_ENV)
                    print((proc.stdout+proc.stderr).replace(pw,"[synthetic]").replace(jwt,"[synthetic]")[-1300:],flush=True)
                    raise RuntimeError(name+" exited during startup")
                time.sleep(.4)
        raise RuntimeError(name+" readiness timed out")
    def ready(port,path):
        docker("exec",tag,"bash","-c",f"exec 3<>/dev/tcp/127.0.0.1/{port}; printf 'GET {path} HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3; read -rt 3 status <&3; [[ $status == *' 200 '* ]]")
    try:
        ports = {}
        for name, fixed, target in [("DB",55422,5432),("AUTH",55429,9999),("REST",55421,3000)]:
            # An ephemeral port stays reserved by this run's relay until cleanup.
            srv=Relay(("127.0.0.1",0 if allocate_ports else fixed),Forward)
            servers.append(srv)
            ports[name]=srv.server_address[1]
            srv.target=target
            srv.tag=tag
        start("",{"POSTGRES_PASSWORD":pw,"POSTGRES_USER":"supabase_admin","POSTGRES_DB":"postgres"},["--tmpfs","/var/lib/postgresql/data:rw,nosuid","--tmpfs","/tmp:rw,nosuid,nodev"])
        wait("PostgreSQL",lambda:docker("exec",tag,"pg_isready","-h","127.0.0.1","-U","supabase_admin"))
        sql(f"""create role postgres superuser; create role anon; create role authenticated; create role service_role bypassrls;
        create role authenticator login noinherit password '{pw}'; grant anon,authenticated,service_role to authenticator;
        create role supabase_auth_admin login createrole password '{pw}'; create schema auth authorization supabase_auth_admin;
        alter role supabase_auth_admin set search_path=auth; grant usage on schema auth to authenticated,anon,service_role;
""")
        start("-auth",{"GOTRUE_DB_DRIVER":"postgres","GOTRUE_DB_DATABASE_URL":f"postgres://supabase_auth_admin:{pw}@127.0.0.1/postgres?sslmode=disable","GOTRUE_SITE_URL":f"http://127.0.0.1:{ports['AUTH']}","API_EXTERNAL_URL":f"http://127.0.0.1:{ports['AUTH']}","GOTRUE_API_HOST":"127.0.0.1","PORT":"9999","GOTRUE_API_PORT":"9999","GOTRUE_JWT_SECRET":jwt,"GOTRUE_JWT_AUD":"authenticated","GOTRUE_JWT_DEFAULT_GROUP_NAME":"authenticated","GOTRUE_EXTERNAL_EMAIL_ENABLED":"true","GOTRUE_MAILER_AUTOCONFIRM":"true","GOTRUE_DISABLE_SIGNUP":"false"})
        wait("GoTrue",lambda:ready(9999,"/health"))
        sql("""create or replace function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'))::uuid$$;""")
        for file in sorted((ROOT/"supabase/migrations").glob("*.sql")):
            if (word_deletion_ledger == 18 and file.name > "20261202093340_discovery_curator_and_account_export.sql"
                    and not file.name.endswith("_atlas_atomic_word_deletion.sql")):
                continue
            if file.name.endswith("_control_and_session_gate.sql"):
                sql((Path(__file__).parent/"legacy-tooltip.fixture.sql").read_text(encoding="utf-8"))
            print("Apply",file.name,flush=True)
            migration=file.read_text(encoding="utf-8-sig")
            day_removal = file.name.endswith("_atlas_atomic_day_removal.sql")
            word_removal = file.name.endswith("_atlas_atomic_word_deletion.sql")
            if day_removal or word_removal:
                # Match the hosted ownership boundary without giving the deploy role superuser.
                sql("""alter schema public owner to postgres;
                alter schema atlas_account owner to postgres;
                alter table public.words owner to postgres;
                alter table public.learning_sessions owner to postgres;
                alter table atlas_account.plans owner to postgres;
                alter table atlas_account.library_versions owner to postgres;
                alter table atlas_account.online_assessments owner to postgres;
                grant usage on schema auth to postgres;
                grant references on auth.users to postgres;
                grant execute on function public.atlas_live_session() to postgres with grant option;
                alter role postgres nosuperuser createrole;""")
                result=sp.run(CLI+["exec","-i",tag,"psql","-U","supabase_admin","-d","postgres",
                    "-XqAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=terse"],
                    input=("set session authorization postgres;\n"+migration).encode(),capture_output=True,env=DOCKER_ENV)
                if result.returncode:
                    # This fixture applies only fixed SQL to synthetic data.
                    error=result.stderr.decode(errors="replace").splitlines()
                    raise RuntimeError(next((line for line in error if line.startswith("ERROR:")),
                        "Day removal DDL exited without a PostgreSQL error"))
                role_filter = "'atlas_day_remover','atlas_day_removal_guard'" if day_removal else "'atlas_word_remover'"
                role_count = 2 if day_removal else 1
                actual=sql(f"""select bool_and(not rolcanlogin and not rolbypassrls and not rolsuper
                    and not pg_has_role('postgres', oid, 'SET') and not pg_has_role('postgres', oid, 'USAGE'))
                    and count(*)={role_count} from pg_roles where rolname in ({role_filter});""")
                if actual != "t":
                    raise RuntimeError("Removal role ownership boundary did not close")
                print(f"PASS {file.name} as non-superuser with temporary SET only",flush=True)
            else:
                sql(migration)
        sql(f"alter role atlas_assessment_api password '{pw}'")
        start("-rest",{"PGRST_DB_URI":f"postgres://authenticator:{pw}@127.0.0.1/postgres","PGRST_DB_SCHEMAS":"public","PGRST_DB_ANON_ROLE":"anon","PGRST_DB_MAX_ROWS":"1000","PGRST_JWT_SECRET":jwt,"PGRST_SERVER_HOST":"127.0.0.1","PGRST_ADMIN_SERVER_PORT":"3001"})
        wait("PostgREST schema cache",lambda:ready(3001,"/ready"))
        for srv in servers:
            threading.Thread(target=srv.serve_forever,daemon=True).start();started.append(srv)
        env={**os.environ,**{f"ATLAS_ISOLATED_{name}_PORT":str(port) for name,port in ports.items()},
             "ATLAS_ISOLATED_TEST_ADMIN_URL":f"postgres://supabase_admin:{pw}@127.0.0.1:{ports['DB']}/postgres",
             "ATLAS_ISOLATED_TEST_WRITER_URL":f"postgres://atlas_assessment_api:{pw}@127.0.0.1:{ports['DB']}/postgres"}
        if word_deletion_ledger:
            env["ATLAS_ISOLATED_WORD_DELETION_ONLY"] = "1"
        def b64(data):return base64.urlsafe_b64encode(data).rstrip(b"=")
        parts=b".".join(b64(json.dumps(v).encode()) for v in [{"alg":"HS256","typ":"JWT"},{"role":"service_role","exp":int(time.time())+600}])
        env["ATLAS_ISOLATED_SERVICE_KEY"]=(parts+b"."+b64(hmac.new(jwt.encode(),parts,hashlib.sha256).digest())).decode()
        if not restore_only:
            test=["bun","--no-install","--no-env-file","test","tests/backend/database/isolated-score-security.test.ts"]
            if plan_conflicts_only:
                test+=["--test-name-pattern","isolated plan conflict"]
            elif any(env.get(name) == "1" for name in ("ATLAS_ISOLATED_STUDY_ENTRY_ONLY", "ATLAS_ISOLATED_LEARNING_MVP_ONLY")):
                if not env.get("ATLAS_ISOLATED_WEB_BUILD"):
                    raise RuntimeError("Targeted study entry requires an isolated browser build")
                test+=["--test-name-pattern","isolated Supabase Auth"]
            sp.run(test,env=env,cwd=ROOT,timeout=340,check=True)
        if include_restore:
            runpy.run_path(str(Path(__file__).with_name("restored-access.py")))["rehearsal"](ROOT,tag,docker,sql,ports)
    finally:
        for srv in started:srv.shutdown()
        for srv in servers:srv.server_close()
        cleanup(tag,active=True)

if __name__=="__main__":
    def cancel(signum, frame):
        raise KeyboardInterrupt("Isolated service run interrupted")
    signal.signal(signal.SIGTERM, cancel)
    p=argparse.ArgumentParser()
    p.add_argument("--cleanup-stopped",metavar="RUN_ID")
    p.add_argument("--skip-restore", action="store_true", help="Run service contracts without repeating the separate archive rehearsal")
    p.add_argument("--restore-only", action="store_true", help="Run the isolated restore regression only")
    p.add_argument("--allocate-ports", action="store_true", help="Reserve disposable loopback ports for service contracts")
    p.add_argument("--plan-conflicts-only", action="store_true", help="Run the targeted account plan service regressions")
    p.add_argument("--word-deletion-ledger", type=int, choices=[18,22],
                   help="Run targeted word deletion contracts on a disposable ledger baseline")
    args=p.parse_args()
    if args.restore_only and (args.skip_restore or args.cleanup_stopped):
        p.error("--restore-only requires an isolated restore run")
    if args.allocate_ports and args.cleanup_stopped:
        p.error("--allocate-ports cannot be used for cleanup")
    if args.plan_conflicts_only and (args.restore_only or args.cleanup_stopped):
        p.error("--plan-conflicts-only requires an isolated service run")
    if args.word_deletion_ledger and (args.restore_only or args.cleanup_stopped or args.plan_conflicts_only):
        p.error("--word-deletion-ledger requires its own isolated service run")
    if args.cleanup_stopped:cleanup(args.cleanup_stopped)
    else:run(include_restore=not (args.skip_restore or args.plan_conflicts_only or args.word_deletion_ledger),
             allocate_ports=args.allocate_ports, restore_only=args.restore_only,
             plan_conflicts_only=args.plan_conflicts_only, word_deletion_ledger=args.word_deletion_ledger)
