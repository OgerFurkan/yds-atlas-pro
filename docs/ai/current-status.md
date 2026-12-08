# Güncel çalışma durumu

- **7 Aralık 2026 · STEP 1 atomik kelime silme.** LOCAL aday 1–500 kayıt için sürümlü silme isteği kullanır. PostgreSQL canlı oturum, hesap, açık görev ve silinen satır sayısını aynı işlemde doğrular. Doğrudan tablo silme yetkisi kaldırılır. Merkezi test, ledger 18/22 uyumu ve yayıma ilişkin sonuçlar güncel LATEST teslimindedir. Uzak yayın yetkisi açık değildir.

- **6 Aralık 2026 · STEP 2 öğrenme düzeltmeleri.** Hatırlama seçenekleri kırmızı, amber ve yeşil durumlarını yeniden kullanır. Keşfet kartı portre oranında, iki yüzü aynı geometride açılır. Kart çevrildiğinde kullanım notu ve mevcut tek örnek çevirisiyle açılabilir. Cevap açıklaması ilgili tek örneği gösterir. Beş seviyeli içerik kütüphanede kalır.
- Puanlı kişisel derste, sunucu sahipliği ve görünür bağlam kelimesini doğruladığında cevap öncesi ve sonrası sözlük açılır. Yazılmamış yerel adımlar salt okunur doğrulama için işlenir. Korunan hedefler, şıklar ve gizli sınav kuralları geçerlidir. Manuel kabul, GitHub CI ve STAGING bu aday için bekliyor.

- **6 Aralık 2026 · STEP 2 ekran yüksekliği.** Öğrenme aşamaları kullanılabilir ekran yüksekliğine göre sıkılaşır. Keşfet kartı kelime, tür, seviye ve anlamı gösterir. Seslendirme ve sonraki kelime yan yana yer alır. Kullanım notları ve örnekler, kütüphane ve cevap açıklamasından erişilebilir. Sonuçta ana eylem ayrıntılardan önce gelir. Sohbet açıcısı dar ekranda oyun gezinmesine yerleşir. Masaüstü oyun düzeninde geri bildirim, soru ve ilerleme kontrollerinin konumunu değiştirmez. Uzun içerik doğal biçimde kaydırılabilir.

- **6 Aralık 2026 · STEP 2 çalışma deneyimi.** Öğrenme ekranında arka plan onayları sayfayı yukarı taşımıyor. Soru ve seçenekler cevap sonrasında yerinde kalıyor. Hatırlama ve Devam için ayrılan alan korunuyor, anlam ve örnekler aşağıda isteğe bağlı açılıyor. Hesaplı puansız bağlam sorusu yalnız mevcut sunucu denetimli tek kelime sözlüğünü kullanır. Çevrimiçi değerlendirmedeki cevap öncesi sözlük sınırı sürüyor.

- **6 Aralık 2026 · STEP 2 öğrenme kuyruğu.** LOCAL aday, sunucunun ilan ettiği 48 adım kapasitesini yalnız öğrenme kuyruğunda kullanır. Eski sunucuyla 16 adım uygulanır. Gövde sınırı 2.048 bayt ve tek sıralı, revision koşullu yazım sözleşmesi korunur. Geri dönüşte, revizyonu değişmiş büyük bir komutun makbuzu doğrulanana kadar yerel günlük saklanır. Dağıtım kapsam dışıdır.

## 6 Aralık 2026 · Fast Track Server Optimization

- Başlangıç STAGING frontend d010078, backend 8269a971, batch API p95 2.203,4 ms, resmi onay 5,25 sn ve oyun içi zorunlu ağ beklemesi 0. Altı eşleştirilmiş istekte Auth ve oturum ile uygulama dışı sürenin toplamı 548–858 ms. Bu küçük örneklem hedefin önündeki tabanı gösterir. Bölge gecikmesinin saf ölçümü değildir.
- İzole backend adayı, görev başlangıcında advisory lock ve süresi geçmiş görev temizliği sonrasında insert’i mevcut görev kontrolüyle birleştirir. Son komut, revision koşullu UPDATE ile mevcut puan yazıcısını tek atomik SQL ifadesinde çalıştırır. Kaybeden eşzamanlı istek mevcut replay/çatışma yoluna döner. Auth iptal kontrolü, RLS, puan sözleşmesi ve şema korunur.
- Render Oregon ve her iki Supabase projesi Sydney. Mevcut altı ölçümde Auth ve taşıma tabanı nedeniyle 500 ms hedefi için topoloji etkisi ayrı doğrulanmalı. Yeni kaynak veya bölge değişimi ayrı onaya bağlı. GitHub CI ve STAGING bu kesin aday için toplu ürün sahibi onayı bekler. PROD NO-GO.

## 6 Aralık 2026 · Fast Track Final Integration

- Onaylı STAGING frontend d010078 ve backend c84bce9. Önceki exact CI 20/20 ve 20 kelimelik tarayıcı/PostgreSQL kabulü geçerli. Bu bölümdeki adayın CI ve STAGING işlemleri ayrı onay bekler.
- İzole aday, opt-in değerlendirme sürelerini açılış, aktif görev, batch ve sonuç makbuzunu kapsayacak şekilde genişletir. PROD süre başlıkları kapalıdır. Onaylı görev sonucunun kaydı ve puan hesabı aynı kilitli transaction içinde tek SQL isteği kullanır.
- 6 Aralık tarihli Render PROD panelinde Word ve Chat modeli Gemini 3.5 Flash-Lite. Kullanıcı mevcut Render anahtarının LOCAL QA dışındaki Google hesabına ait olduğunu bildirdi. STAGING/PROD proje ve kota eşlemesi doğrulanmadı. Önceden doğrulanan LOCAL QA Free Tier kanıtı yalnız LOCAL QA için geçerli.
- PROD 8c11c71, ledger18. PRE ledger22. 6 Aralık salt okunur listede yönetilen fiziksel PROD yedeği yok. 3 Aralık ledger3 restore makbuzu tarihsel. Kullanıcı güncel PROD restore makbuzuna sahip olmadığını bildirdi. Güncel restore ve ayrı yayın onayı açık.

## 6 Aralık 2026 · Birleşik MVP stabilizasyonu

- Günlük hazırlama, geçerli çekimlerin kaynak kaydından alınmadan önce kontrol edilmesi nedeniyle bazı örnekleri eliyordu. Tekil, toplu ve günlük AI yolu mevcut sözcük biçimi tanıyıcısını ortak dönüşümde kullanır. Kullanıcı anlamı, puanı ve taslağı korunur.
- Önceki gerçek Consolidate reddinin ayrıntısı kaydedilmemişti. Regresyon testi doğrulanmış ürün hatasını ve geçersiz girdilerin reddini ayrı ölçer. Gerçek sağlayıcı, izole servisler ve yayın kapılarının sonucu LATEST kanıtındadır.

## 6 Aralık 2026 · Günlük çalışma içerik tamamlama

- STAGING manuel içerik kabulü FAIL. Çalışma seçimindeki “Eksikleri tamamla” eylemi ortak havuzla sınırlıydı. Hello, Hi ve Consolidate için havuzda kayıt yoktu. Bu hazırlama isteği Gemini'ye ulaşmadı.
- LOCAL dialogda ortak kaynak ve AI eylemleri ayrı. Ortak kaynak önce taranıyor. Kullanıcı AI'ı seçtiğinde yalnız açık kalan kelimeler için güncel sağlık kontrolü yapılıyor. Yeniden deneme AI seçimini ve hazırlanmış kayıtları koruyor.
- Örnek ve çeviri doğrulaması ile sürüm kontrollü yazım kullanılıyor. Ağsız tarayıcı regresyonu üç kelimeyi ve karışık ortak kaynak/AI akışını kapsıyor. Sahte sağlayıcı ile çalışan test, gerçek Gemini kabulü değildir.

## 6 Aralık 2026 · Puan kaydından sonra yeni görev

- `c84bce9` üzerinde geçmiş gün sonucu kaydedildikten sonra kütüphane yenilenmeden başlatılan puanlı görev, öğrenilmiş kelimeleri göndererek `INVALID_ASSESSMENT` alabiliyordu.
- İstemci sonuç doğrulanınca kütüphaneyi arka planda yeniler. Yeni kişisel puanlı görev, güncel okuma bitince uygun kelimeleri seçer. Tarayıcı regresyonu gecikmeli yanıtı masaüstü ve telefon profillerinde sınar.

## 6 Aralık 2026 · Kişisel öğrenme paketi

- Yeni günlük, geçmiş gün, kütüphane ve özel liste görevleri aynı yerel ders ve final motorunu kullanır. Özel listede kütüphanede hazır olan kelimeler yeniden içe aktarılmaz. Yenileme sonrasında sunucunun işlediği komutun makbuzu tekrar alınırken, yeni yerel adımlar aynı kayıt kuyruğuna eklenebilir.
- Resmî sonuç sunucuda hesaplanır ve işlem bir kez kaydedilir. Açık kişisel görev parametresini göndermeyen istemcilerin değerlendirmesi ve önceki oturumlar mevcut sözleşmeyle çalışır.
- Kesin LOCAL kaynak ve kabul ölçümleri güncel LATEST paketinde tutulur. Bu aday için STAGING kabulü henüz yapılmadı.

## 6 Aralık 2026 · Günlük plan üzerinden görev açılışı

- STAGING `12fd175` manuel kabulü ikinci günde 2 hazır, 3 eksik kelimeyle başlatırken plan eşitlemesinde takıldı. Önceki sürüm, seçilen kelimeler sunucuda atanmış olsa da her başlangıçta planı yeniden okuyordu. Plan yazımı iptal sinyali almıyordu.
- LOCAL aday, doğrulanmış planı kullanarak gereksiz okumayı kaldırır. Görev başlatma isteği güncel üyeliği sunucuda denetler. Gerekli plan kaydı süreli ve iptal edilebilir. Belirsiz yazımın komut kaydı korunur, çakışan planın üzerine yazılmaz.
- Oyun motoru, backend ve canonical migration dosyaları değişmedi. LOCAL kanıtları ve kesin aday LATEST paketindedir.

## 5 Aralık 2026 · STAGING görev açılışı ve LOCAL düzeltme

- STAGING `c29430c` manuel kabulü görev açılışında zaman aşımıyla başarısız oldu. Eski 1.500 ms okuma süresi Auth, aktif oturum ve eski sonuç sorgusunu birlikte kapsıyordu. Kullanıcının ilk hatalı isteğinin izi bulunmadı, üç okuma senaryosu LOCAL'de ayrı ayrı yeniden üretildi.
- LOCAL aday aktif oturumu ve son sonucu tek istekte denetler. Yeni görev bağlantı sorunu sonrası aynı komut kimliğiyle doğrulanır. Eğitim ve günlük final motoru önceki adayla aynı. STAGING ve PROD için işlem yapılmadı.

## 5 Aralık 2026 · Günlük finalde yerel değerlendirme

- Önceki aday manuel kabulden çekildi. Yeni günlük plan oturumları eğitim ve finalde aynı ders paketini ve sıralı kayıt kuyruğunu kullanır. İçerik, hesaba atanmış mevcut kelimelerle sınırlıdır.
- Günlük finalin görünür geri bildirimi ve bir sonraki adıma geçiş yerelde çalışır. Sonuç ekranı sunucunun onayını bekleyen durumu hemen gösterir. Puan ve öğrenme kaydı yalnız sunucu kendi ders anlık görüntüsünü yeniden oynattığında oluşur.
- Başka değerlendirmeler ve önceden açılmış oturumlar mevcut politikalarını kullanır. Performans ve servis kabulü için nihai LATEST kanıtlarını kullan. Manuel kabul ve STAGING bu çalışmanın dışında.

## 5 Aralık 2026 · Lesson Package ve final gecikmesi

- STAGING `95c1eaa` teknik eğitim ölçümünde p95 14 ms verdi. Kullanıcı nadir Devam beklemesi nedeniyle manuel kabulü reddetti. Tam ürün kabulünde son kontrol kullanılabilirliği, p99 ve maksimum ile sunucu onayı ayrı ölçülür.
- LOCAL aday, mevcut anlık görüntüyü sürümlendirir ve eğitim günlüğünü tarayıcı kilidiyle yeniden açılabilir hale getirir. Doğru final yanıtında güven ve Devam tek komutta gönderilir. Eşleştirmede yalnız hesaba ait tek anlamlı tahminler yerel olarak gösterilir.
- Gizli soru doğrulaması ve resmî sonuç sunucuda kalır. Güncel kesin kaynak ve gerçek LOCAL ölçümleri teslim makbuzundadır. STAGING ve PROD ayrı onaya bağlıdır.

## 5 Aralık 2026 · Non-Blocking Learning Flow LOCAL

- Exact başlangıç ağacı `59999453381c861667e7cbd1561f36d979211a39`. Yeni çevrimiçi görevlerde eğitim akışı ve grup geçişleri mevcut oyun motoruyla yerelde sürer. Sınırlı ve sıralı kayıt, hesap ve oturum kurallarını uygulayan mevcut sunucuya gider.
- Gizli final içeriği, güven derecesi ve resmî sonuç sunucuya bağlı. Gerçek tarayıcı, PostgreSQL ve merkezi kalite kabulü ayrı kanıttır. Bu aday yalnız LOCAL kapsamındadır.

## 5 Aralık 2026 · Responsive Learning Flow LOCAL adayı

- Exact başlangıç 8ca61c4. STAGING ve PROD için ayrı kullanıcı kabul ve yayın onayı gerekir.
- Keşfet ve eğitim soruları güvenli ön gösterim kullanır. Sınırlı eğitim komutları birlikte kaydolur. Puan, hesap ve oturum otoritesi sunucuda kalır. Sonraki gizli final soruları güncel doğrulamadan sonra gelir.
- Ürün prensibi AGENTS.md'de. LOCAL kabul ve ölçüm kanıtları teslim paketinde.

## 5 Aralık 2026 · Eğitim eşleştirmesi LOCAL düzeltmesi

- İlk manuel ortam yapay 1.000 ms gecikmeyle açılmıştı. Normal manuel ortamda gecikme kaldırıldı. Oturum okuması geçici bağlantı hatalarını sınırlı yeniden denemeyle ele alır.
- Eğitim tahtasında yalnız hesaptaki doğrulanabilir mevcut anlamlar kullanılarak yeşil ve kırmızı geri bildirim yerelde gösterilir. Veri uyuşmazlığında tahta sunucu sonucuna döner. Final eşleştirme sunucu sonucuna bağlı kalır.
- Kuyruktaki kullanıcı seçimleri mevcut otorite, revizyon ve kayıt kurallarıyla sırayla gönderilir. Yeni backend kontratı, migration ve yayın yok.

## 5 Aralık 2026 · Eşleştirme etkileşimi önceki LOCAL prototipi

- B.1.2 tabanında puanlı eşleştirme, sunucu yanıtını beklerken uygun diğer iki taşı kabul eder. Başarılı yazım sonrası sıradaki çift güncel revizyonun kapalı tokenlarıyla gönderilir. Yanlış yanıt kuyruğu duraklatır.
- Onayı belirsiz komut aynı kimlikle tekrar doğrulanır. Yenilemede gönderilmemiş seçimler temizlenir ve kullanıcı bilgilendirilir. Revizyon çakışmasında sunucudaki tahta yeniden okunur.
- Yerel geri bildirim seçimi ve doğrulama durumunu gösterir. Doğru/yanlış, puan ve tamamlanma sunucu sonucuna bağlıdır. LOCAL prototip için yayın kararı alınmadı.

## 4 Aralık 2026 · Release B.1 güvenli LOCAL hotfix

- Release A `5fafb858` tabanında eşleştirmede ilk seçim, tek komutla çift doğrulaması, bekleyen öğrenme eylemlerinin görsel geri bildirimi ve Inspector hedef sözcük algılaması izole edildi. Önceki backend çift komutunu reddederse açık yeni sekme tahtayı yeniden okur. Kaydedilmiş soru biçimi ve eski istemci komutları korunur.
- Tam Release B.1 NO-GO. Dil kabulü, ETA kalibrasyonu, doğrudan DB günlük sınırı ve özel Coach açık. Uzak kimlik, CI, STAGING, güncel Recovery ve PROD kapıları dağıtımdan önce doğrulanacak.

## 3 Aralık 2026 · Complete MVP Stabilization

- Product Audit V2 adayı üzerinden devam edildi. Genel kabul NO-GO. 62 maddede 47 PASS ve 15 BLOCKED. Ana çalışma ağacındaki 56 kayıt ve canonical SQL dosyaları korundu. Uzak yazma veya dağıtım yapılmadı.
- Çoklu legacy/online iptali, eski cihaz makbuzu ve oyun ekranına geçişte güncel sunucu durumunun okunması yerelde düzeltildi. Başka hesaba iptal kanıtı verilmez ve aktif değerlendirme kilidi korunur.
- AI Coach kapasite rezervi ve süreli adil admission eklendi. Readiness için güvenli alt kodlar kaydediliyor. Gerçek Gemini, fiziksel cihazlar, geçmiş olay korelasyonu ve canlı 503 alt nedeni açık. Kalıcı gün/kelime silme için atomik tasarım hazır ve özellik kapalı.

- **3 Aralık 2026 · Final Release Fast Track.** STAGING, 96c23f0 ve ledger21 ile yayında. LOCAL adayda Focused Hero, hesap özeti yüklenirken yerinde kalır. Atlas Coach, görev koruması etkinse kullanım sınırını açıklar ve mesaj göndermez. 60 FPS video yalnız özel LOCAL incelemede kullanılır. Dağıtım hakkı, gerçek AI ve manuel ürün kabulü açık. Recovery DEFERRED.

- **2 Aralık 2026 · Final LOCAL Release Closure.** Günlük Keşif tek tıkla seçili aksanı oynatır. Aksan menüsü ayrı çalışır. Ortak oynatıcı ilk isteği sınırlı süre bekletir, oynatma sinyalini izler ve eski istekleri temizler. Fiziksel ses ve manuel ürün kabulü bekleniyor. STAGING readiness 503 kök nedeni açık.

- **2 Aralık 2026 · Final Production Readiness LOCAL.** Takvim navigasyonu ve seri hiyerarşisi düzeltildi. Kelime açıklaması Atlas Coach’u gizlemez. Günlük Keşif için yetkisi sınırlı, AI kullanmayan yayın komutu ve kesin commit sonrası geri okuma hazırlandı. Hesap dışa aktarımı hedef ve keşif yanıtlarını kapsar. Uzak readiness 503 kök nedeni açık. STAGING, PROD ve manuel ürün kabulü ayrı.

- **2 Aralık 2026 · LOCAL Atlas animasyonu.** Unified Backend önizlemesinde önceki 60 FPS çalışma videosu yeniden etkin. Yerel çalıştırıcı mevcut dosyayı SHA-256 doğrulamasıyla önizlemeye ekler. Yayın adayı statik Atlas görselini kullanır.

- **2 Aralık 2026 · LOCAL Coach ve hedef kartı düzeni.** Coach, her iki kenarda özgün asimetrik balon köşesini kullanıyor. Mobil günlük hedefte tamamlanan kelime ve yüzde, tam genişlikteki ilerleme çubuğunun üstünde aynı hizada.

- **2 Aralık 2026 · LOCAL Coach kuyruğu ve hedef kartı.** Sohbet balonunun kuyruğu yerleştiği kenara bakıyor. Mobil hedef kartında başlık, günlük sayı ve ilerleme ayrı görsel ağırlıklara sahip.

- **2 Aralık 2026 · LOCAL mobil düzen ve Coach konumu.** Kısa telefon ekranında hero ve Günlük Keşif daha kompakt. Marka çizgisi başlığın son söz grubuna bağlı. Atlas balonu dokunma, fare veya klavyeyle iki kenarda istenen yüksekliğe taşınır. Kaydedilmiş konum yenilemede korunur. Bu LOCAL değişiklikler önceki backend kabulünün üzerine uygulanır. STAGING readiness 503 kök nedeni ve manuel ürün kabulü açık.

- **1 Aralık 2026 · V5.5.1 Unified Final Polish.** LOCAL ana sayfaya seçili ayın hedef günleri, benzersiz çalışılan ve eklenen kelimeleri, tüm zamanların seri rekoru, kompakt ay navigasyonu, Günlük Keşif yerel gün sayacı, ortak Inspector ve UK/US kontrolleri eklendi. Coach konumu dört köşeden biri olarak ayarlanabiliyor. Soru cümlesi, cevap sonrasında ortak Inspector kullanıyor. Sınırlı mock üretim çekirdeği yerel dosya deposuyla test edilir. 30 soru ve 30 ifadeden oluşan paketli havuz uygulamada aktiftir. Gerçek sağlayıcı ve uzak zamanlayıcı kapalıdır. Önceki readiness 503 kök nedeni açık. Görsel kabul ve ayrı yayın kararı bekleniyor.

- **1 Aralık 2026 · V5.5 Design Precision.** İzole LOCAL adayda Günlük Keşif dört seçenekli 30 YDS sorusu ve 30 akademik ifade sunar. İstanbul günü ve hesap izolasyonu korunur. Kategoriler 2 Aralık’tan başlayarak döngüye dengeli yayılır. Keşif kartları içerikle boyutlanan ortak alanlara, takvim daha kompakt Royal Iris düzenine sahip. Takvim açıldığında ay adı, tamamlanma ve rekor karşılaştırması görünür. Ana sayfa, kütüphane ve öğrenme sonuçlarındaki temel sayaçlarda ortak Number Ticker kullanılır. V5.4.4 HTTP 503 kök nedeni doğrulanmadı. Manuel ürün kabulü ve ayrı yayın onayı bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.4 responsive.** LOCAL ana sayfa, kullanılabilir alana göre yerleşen hero ve kütüphane kartları, dar ekranda taşmayan menü ve ay değişiminde sabit yüksekliğini koruyan çalışma takvimiyle güncellendi. Manuel ürün kabulü ve ayrı STAGING izni bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.4.** LOCAL ana sayfada Atlas AI Coach sabit konumlu yazma alanı, karşılama ekranında tek maskot, aktif sohbette 36 px portre, dış tıklamayla kapanma ve morphing ve açıkken sürekli görünen ışıltılar kullanan kompakt launcher metin geçişleriyle güncellendi. Çalışma takvimi seçili ayın hedef günlerini gösteriyor. Manuel ürün kabulü ve ayrı STAGING izni bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.3.** Ana sayfa takvimi varsayılan açık ve doğal yükseklikle animasyonlu. Gerçek haftalık ritim ve rekor özeti, yalnız tekrar gerektiren kelimelerde görünen öneri, navbar çizgisi ve sahne köşeleri güncellendi. Yayın adayı statik Atlas’ı kullanır. Manuel ürün kabulü ve ayrı STAGING izni bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.2.** Ana sayfa hizalaması, %0 hedef çubuğu, çalışma takvimi, kütüphane kartları ve navigasyonun görsel ayrıntıları güncellendi. LOCAL inceleme mevcut 60 FPS videoyu, yayın adayı statik Atlas’ı kullanır. Manuel ürün kabulü ve ayrı STAGING izni bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.1.** Ana sayfa gerçek kütüphane durumuna göre çalışma önerir. Düzenlenmiş 60 FPS animasyon mevcut loopback uygulamasındaki manuel inceleme build’inde kullanılır. Yayın adayı statik Atlas’ı kullanır. Manuel ürün kabulü ve ayrı STAGING izni bekleniyor.

- **1 Aralık 2026 · Focused Hero V5.4.** Özel LOCAL inceleme, mevcut 60 FPS Atlas videosunun sürekli oynatılması için güncellendi. Statik Atlas kullanan yayın adayı mevcut ürün işlevlerini koruyor. Teknik ve medya kanıtları V5.4 tesliminde. Manuel kabul ve ayrı STAGING onayı bekleniyor.

- **30 Kasım 2026 · Focused Hero V5.3.** LOCAL aday, statik Atlas maskotu, tekrar grubu, ortak çalışma serisi ve Coach yüzeyleriyle güncellendi. Animasyon karşılaştırması ayrı loopback önizlemesinde. Teknik kabul kanıtı V5.3 tesliminde. Manuel ürün kabulü ve ayrı STAGING onayı bekleniyor.

- **30 Kasım 2026 · Step 7B.4.** Önceki adayın ürün kabulü reddedildi. Premium modernizasyon, yerel izole çalışma ağacında gerçek React ekranlarına uygulandı. Diğer LOCAL oturum korundu. Focused Hero V5 LOCAL çalışıyor. Maskot görselleri korunarak navbar pusulası amblemle eşleştirildi ve ortak renk sistemi ile ana sayfa ayrıntıları düzenlendi. Focused Hero V5.1, navbar tema geçişi, ana sayfa sayaçları, çalışma butonu ve sonuç doğruluğu için Atlas Motion stilini kullanır. Highlighter bağımlılığı mevcut olmadığı için V5 alt çizgisi korundu. Focused Hero V5.2 tema geçişini, sağ alt Coach erişimini ve çalışma serisi takvimini güncelliyor. LOCAL manuel kabul ürün sahibini bekliyor. Gerçek AI ve yayın kapsam dışı.

- **27 Kasım 2026 · LOCAL temel kabul.** Step 1 ön denetimi, Step 2 veri/güvenlik, Step 3 kalite ve Step 4 Recovery kabulü tamamlandı. Ürün sahibi korumalı disk provasını PASS bildirdi. SessionId `3a695cbac73d4c8e89d8f6b3fade7b6b`, PackageId `ca435aec67e14de7b849d7937272b726`, backup 2834 ms. [Recovery kanıtı](../architecture/recovery-operations.md).
- **Step 5.** Ürün sahibi LOCAL kabulünü tamamladı. Önceki Windows release 25/25 PASS (0). 58 arşiv kaydı ve 30 temizlik sonucu doğrulandı. [Kapanış ve testler](../architecture/quality.md).
- **Step 6.** Bütünleşik LOCAL release 25/25 PASS (exit 0). Step 6 LOCAL teknik kabulü önerilir. Test edilen fingerprint `9b350f9eaf23b23e3a0712eaa4609b90eb58a1ba72c8f4f6bfc6056bf84e0a00`. Kanıtlar `%LOCALAPPDATA%/AtlasProjectArchive-Step5-8cb89364/step-6-local-acceptance-313717aa` altında. PRE, gerçek Gemini ve cihaz testleri bekliyor.
- **Step 7A.** Salt okunur envanter tamamlandı. GitHub `atlas-staging` ve taslak #30 doğrulandı. 7B BLOCKED. Güncel PRE katalog/Recovery, Render ve Vercel hedef/tetikleyici kanıtı ve ayrı toplu onay bekleniyor. Rapor `%LOCALAPPDATA%/AtlasProjectArchive-Step5-8cb89364/step-7a-staging-transition-9caa1f8d` altında.
- **Step 7 kapsam ve temizlik.** GitHub’da `main`, `atlas-staging` ve #30 aday dalı kaldı. LOCAL temizlik ve tarihsel Git bundle kabul edildi.
- **Step 7 nihai LOCAL adayı.** PR #30 tabanına göre kaynak farkı, release kanıtı ve koşullu 7B onay paketi `%LOCALAPPDATA%/AtlasProjectArchive-Step5-8cb89364/step-7-final-rc-eda9fe51` altında. PRE katalog, uyumlu geri dönüş ve ayrı 7B onayı geçişin önkoşullarıdır.
- **Repository mimarisi.** Buna ait LOCAL aday, kaynak snapshot'ı ve koşullu PRE geçiş paketi `%LOCALAPPDATA%/AtlasProjectArchive-Step5-8cb89364/enterprise-repository-review-9bccbeac` altında. PRE migration uzlaştırması, doğrulanmış Recovery noktası ve ayrı onay geçiş önkoşullarıdır.
- **Fiziksel repository düzeni.** Playwright girişleri ve test altyapısı `frontend/config/playwright/` altında. Koşu çıktıları `.artifacts/` altında.
- **Nihai Enterprise LOCAL adayı.** Büyük modüller domain ve lifecycle sınırlarına göre ayrıldı. [Mimari denetim](../architecture/overview.md#refactoring-policy) private import, yerleşim ve takip edilen çıktı ihlallerini yakalar. Bu adayın ham release sonucu ve kaynak fingerprint’i `YDS-Atlas-Final-Enterprise-Engineering-Review.zip` tesliminde doğrulanır.
- **Definitive Architecture LOCAL adayı.** Öğrenme, sohbet, kütüphane, Control Center ve backend HTTP/AI ayrımları uygulandı. Merkezi policy büyük modül büyümesini ve yanlış yerleşimi engelliyor. Nihai fingerprint ve ham release sonucu `YDS-Atlas-Definitive-Architecture-Closure.zip` kanıtındadır.
- **Yol haritası.** Step 6 bütünleşik LOCAL kabulü, Step 7 PRE geçişi, Step 8 PRE testleri, Step 9 PRE kabulü ve Step 10 PROD kabulü. Sonraki aşama ürün sahibi onayı gerektirir.
- **Hosted kabul.** PRE kimlik, Auth, TLS, büyük arşiv streaming ve hosted restore açık. PROD bağımsız saklama, monoton witness, kesintisiz çalıştırıcı ve dış alarm teslimi bekliyor. Gerçek DPAPI export/import, fiziksel ikinci cihaz ve Vault anahtarı ayrı kabul ister. [Yayın yol haritası](../deployment.md).
- **Kanıt saklama.** Tarihsel diff, ham rapor ve görsel manifesti `%LOCALAPPDATA%/AtlasProjectArchive-Step5-8cb89364` altındadır. Korunan Recovery yedekleri ve anahtarlar yerindedir.
