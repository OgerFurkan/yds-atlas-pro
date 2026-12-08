# Atlas Engineering Workflow

Atlas Flow Registry `scripts/quality/flow-registry.json` içinde F01–F22 akışlarını kaynak, ters import bağımlılıkları, API, SQL nesnesi, gerçek test başlığı, fixture, ortam ve açık kabul kalemiyle bağlar. Sonuç emülasyon ve prod kanıtını ayrı tutar. Herhangi bir bilinmeyen runtime/config değişikliği tüm akışlara genişler. Etki önerisi tam CI kapsamını azaltmaz.

## Q0–Q5 ve işletim

- Q0 için gerçek Git ancestry, temiz exact aday, test kaynağı, risk, kapsam ve ortam bilgilerini tek görev manifestinde kaydet. `bun run quality:quick` korumalı kaynak tabanına göre tarihsel test kaybı, zorunlu test başlığı, işaretler ve diff uygunsuzluklarını denetler. GitHub dal tabanı canlı kodun atasıysa eski tarihsel test konumları taşınabilir. WF-01B sonrası yeni korumalı taban canlı koddan türediğinde her iki taban da denetlenir.
- Q1/Q2 için `bun run quality:local --synthetic-schema`. Erken audit, diff ve Biome hatası pahalı tarayıcı koşusunu engeller. Bun, Node, PGlite ve Chromium anlamlı yürütme sayılarına ek olarak mevcut keşif, skip, retry ve assertion kontrollerini kullanır. GitHub job adı `test` korunur. PR merge SHA, iki parent, head tree, run ID ve attempt sabitlenir. Yüklenen tek makbuz fixture veya tarayıcı içeriği içermez.
- Q3 için `bun run quality:services --synthetic-schema` ve `bun run quality:advisories`. Windows Docker Desktop Linux pipe veya Linux root sahipli yerel Docker socket, kurulu üç imaj, ağsız konteynerler ve loopback relay gerekir. Var olan imaj kimlikleri ve etiket/sahiplik kapsamlı temizliğin geri okuması makbuza girer. Linux üzerinde gerçek koşu kanıtı oluşana kadar aynı exact adayın onaylı izole servis makbuzu zorunlu. `quality:release` içinde bulunan Recovery profili ayrı izinle çalıştırılır.
- Q4/Q5 için sağlayıcı okuyucusunun, CI makbuzu doğrulayıcısının ve ürün sahibinin kimlikleri bağımsız olmalıdır. `node scripts/quality/verify-release.mjs <staging|prod> <operation> <bundle.json> <trusted-policy.json> <trusted-policy-sha256> <new-receipt.json>` yalnız doğrulama makbuzu üretir. Dışarıdan sabitlenen Ed25519 güven politikası ve tamlık kontrolü gerekir, fixture anahtarları güven kökü olamaz. WF-01B korumalı işletim/signer kaynaklarını ayrı onayla bağlar. Aynı release/app ortamı için eşzamanlı iki operatörün ilerlemesi engellenmelidir.
- PROD makbuzu ayrı STAGING kabulü, 0 TL sınırı, kesin önceki şema ve exact backend/frontend hedef kimliklerini ister. Migration gerekiyorsa canonical SQL hash, ledger öncülü, RLS/ACL ve bekleyen oturum kontrolü gerekir. Uygulama geri dönüşü ayrı kalır. Ana veriyi restore etme ayrı yetkiye bağlıdır. Backend readback sonrasında exact production-env frontend artifact’ı kontrol edilir. Canlı gözlem TLS, readiness, CORS/Auth sınırları, asset hash ve sınırlı hata penceresini doğrular.

## CI ve 0 TL

CI restore cache anahtarı işletim sistemi, işlemci mimarisi, lockfile ve pinli çalışma zamanı girdilerini kapsar. Yalnız paket indirme cache’i saklanır. Her koşu frozen install yapar. PR cache’e yazmaz. Tarayıcı kurulumu pahalı kapılardan önce çalışan statik ve birim kapılarının arkasındadır. CI hızlı/başarılı süreleri WF-01B’de aynı kaynak ve kapsamla ölçülür. Yerel süre hosted CI p95 yerine geçmez.

## Test kanıtı ve teslim

Bir akışta dosya başlığı veya mock geçtiğinde gerçek sahibi, DB yazımı ya da fiziksel cihaz sonucunu yalnız ilgili receipt doğrular. [Kanonik CI/CD denetimi](https://github.com/OgerFurkan/atlas-project-memory/blob/main/CI_CD_AUDIT.md) A01–A13 ve kalan hosted/device hedeflerini taşır. Paket, tek exact source arşivi ve fingerprint, Git diff, kapsam, temizlenmiş makbuzlar, panel belirsizlikleri ve önceki kanıtların SHA-256 referanslarını içerir.
