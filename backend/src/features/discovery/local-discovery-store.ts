import { link, mkdir, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type DailyPublication, dailyPublicationSchema, discoveryDate } from "@yds-atlas/shared";
import type { DiscoveryStore } from "./daily-content";

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

export function localDiscoveryStore(root: string): DiscoveryStore {
  const publicationPath = (day: string) => join(root, `${discoveryDate.parse(day)}.json`);
  async function read(day: string) {
    let bytes: string;
    try {
      bytes = await readFile(publicationPath(day), "utf8");
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
    const edition = dailyPublicationSchema.parse(JSON.parse(bytes));
    if (edition.day !== day) throw new Error("Discovery publication date mismatch");
    return edition;
  }

  return {
    read,
    async recent(day) {
      const since = new Date(Date.parse(`${discoveryDate.parse(day)}T00:00:00Z`) - 30 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const names = await readdir(root);
      const publications = await Promise.all(
        names
          .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
          .map((name) => name.slice(0, 10))
          .filter((date) => date >= since)
          .sort()
          .map(read),
      );
      return publications.filter((value) => value !== null);
    },
    async reserveAttempt(day, limit) {
      for (let index = 0; index < limit; index++) {
        try {
          await writeFile(join(root, `${discoveryDate.parse(day)}.attempt-${index}`), "", {
            flag: "wx",
          });
          return true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
      return false;
    },
    async publish(publication: DailyPublication) {
      const validated = dailyPublicationSchema.parse(publication);
      const path = publicationPath(validated.day);
      const temporary = join(root, `.pending-${crypto.randomUUID()}`);
      await writeFile(temporary, JSON.stringify(validated), { flag: "wx", mode: 0o600 });
      try {
        await link(temporary, path);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      } finally {
        await unlink(temporary);
      }
    },
    async exclusive<T>(operation: () => Promise<T>) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      const lock = join(root, ".scheduler");
      try {
        await mkdir(lock);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return "busy";
        throw error;
      }
      try {
        return await operation();
      } finally {
        await rmdir(lock);
      }
    },
  };
}
