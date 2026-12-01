# Sayfa Sesi

[English](README.md) · Türkçe

Sayfa Sesi, PDF sayfalarını müzikle eşleştiren ve kitaba sorduğun sorunun kaynağına dönmeni sağlayan yerel bir okuyucu. Mangada bir sahneye gelince o sahnenin müziğinin çalmasını istiyordum. Bu fikir zamanla manga, roman ve teknik kitaplar için bir okuyucuya, kişisel kitaplığa ve birlikte okuma odasına dönüştü.

## Ana kullanıcı akışı

1. **Bir kitap aç.** Ana ekrandaki manga veya roman örneğini dene. Kendi kitabın için **My Library** üzerinden giriş yap, PDF’yi yükle ve türünü seç. Analiz, kitabın türüne göre farklı ayrıntılara odaklanır.
2. **Oku ve kaldığın yere dön.** **Previous** ve **Next** ile sayfa çevir ya da sayfa numarası gir. Ardışık sayfalar kitap yaprağı gibi döner. Cihazındaki hareketi azaltma ayarı açıksa sayfa doğrudan geçer. Özel not ekleyebilir, okuma temasını değiştirebilir veya tam ekrana geçebilirsin. **Continue reading**, son kitabı kaydedilmiş sayfadan açar.
3. **Bölüme müzik bul.** **Mood and chapter summary** altında en fazla sekiz sayfa seç. İstersen bir atmosfer yaz. **Quick analysis** alıntıları, sahne aralıklarını ve müzik önerilerini hemen gösterir. **Expand with AI** önce hızlı sonucu açar, sonra yerel modelden gelen ayrıntıları ekler. Her sahnenin kaynak sayfasına dönebilir ve müziğin nerede başlamasının önerildiğini görebilirsin.
4. **Çalma listeni oluştur.** Önerilen parçaları dinle, istediklerini **Add to draft** ile taslağa ekle ve listeyi kaydet. Katalogdan elle parça seçebilir, başlangıç saniyesiyle YouTube bağlantısı ekleyebilir ve listeye kapak yükleyebilirsin. Listeyi seçip sesi açınca parçalar atandıkları sayfalarda oynatılır.
5. **Kitabına soru sor.** **Ask My Book** üzerinden bir sayfa aralığı seç ve sorunu yaz. Yerel model kısa bir cevap, gerekçe ve tıklanabilir kaynak verir. Alıntılar cevabı desteklemeye yetmezse uygulama hangi bilginin eksik olduğunu gösterir.

### Topluluk listeleri ve okuma odası

- **Topluluk listeleri**, aynı kuruluma giriş yapan, birebir aynı PDF’yi yükleyen ve aynı kitap türünü seçen okurlara açılabilir. Paylaşılan listenin kapağı da görünür. Her okurun PDF’si ve özel notları kendi kitaplığında kalır.
- **Reading room → Start room** ile oda açıp aynı PDF’ye sahip okurlara davet gönderebilirsin. Katılan kişi oda sahibinin sayfasını takip edebilir veya takibi duraklatıp kendi hızında okuyabilir. Oda, sayfayı ve çevrim içi okur sayısını paylaşır. En fazla sekiz hesap katılabilir. Oda altı saat sonra veya sunucu yeniden başlayınca sona erer.

## Teknolojiler ve mimari

| Teknoloji | Sayfa Sesi’nde ne yapıyor? |
| --- | --- |
| C#, ASP.NET Core ve .NET 10 | Okuyucuyu ve API’yi sunar. Çerezle oturum açmayı, PDF yüklemeyi, listeleri, analizi ve oda erişimini yönetir. |
| SQLite ve Microsoft.Data.Sqlite | Hesapları, PDF’leri, çıkarılan metni, okuma konumunu, notları, listeleri, kapakları ve analizleri saklar. Varsayılan veritabanı `App_Data/sayfa-sesi.db` konumunda oluşur. |
| HTML, CSS ve vanilla JavaScript | Okuyucuyu, kitaplığı, pencereleri ve mobil düzeni oluşturur. Web Animations API sayfanın geçiş yönüne göre dönmesini sağlar. |
| PDF.js ve PdfPig | PDF.js sayfayı tarayıcıdaki canvas üzerinde çizer. PdfPig metin katmanını çıkarır ve ayrı düşen büyük baş harf gibi dizgi sorunlarını kontrol etmek için harflerin konumunu verir. |
| Ollama ve Qwen | İsteğe bağlı analizi ve soru-cevap işlemini yerelde çalıştırır. Uygulama modele numaralı alıntılar verir ve PDF’ye bağlantı oluşturmadan önce dönen kaynak numarasını kontrol eder. |
| HTML Audio, Web Audio ve YouTube oynatıcısı | Katalog kayıtlarını çalar, örnek okuyucunun sesini üretir ve video bağlantılarını seçilen saniyede açar. |
| Server-Sent Events ve EventSource | Sayfa değişikliklerini ve çevrim içi okur bilgisini sunucudan oda üyelerine aktarır. |

Yükleme sırasında sunucu PDF’nin SHA-256 parmak izini hesaplar ve çıkarılan metni sayfa sayfa saklar. PDF.js orijinal dosyayı bu işlemden bağımsız olarak gösterir. Analizde önce kaynak alıntıları hazırlanır. Parçalar sahnenin atmosferine, enerjisine, önceki dinlemelere ve okurun tercihine göre sıralanır. Yerel model açıksa hızlı sonuç gösterildikten sonra ek ayrıntı gelir. Birlikte okumada ise parmak izi dosyaları eşleştirir ve herkes kendi PDF’sini açar.

## Projede zorlandığım ve öğrendiğim şeyler

| Karşılaştığım sorun | Bundan ne öğrendim? |
| --- | --- |
| **Ekranda düzgün görünen PDF’nin metni bozuk çıkabiliyordu.** Büyük baş harf kelimeden ayrılıyor, bazı kelimeler satır sonunda bölünüyordu. | Sayfayı çizmenin ve metni çıkarmanın ayrı problemler olduğunu öğrendim. Büyük baş harfin sonraki kelimeye ait olup olmadığını harf konumlarından kontrol ettim ve metni modele vermeden önce hazırladım. |
| **İlgili pasajı bulmak soruya cevap vermeye yetmiyordu.** Kavram sorusuna yalnızca benzer kelimelerin geçtiği yerler gelebiliyordu. Yerel model bazen gecikiyor veya kendisine verilmemiş bir kaynağı seçiyordu. | Önce ilgili alıntıları seçmeyi, modelden cevap ve gerekçeyi ayrı istemeyi ve kaynak numarasını gönderilen alıntılarla doğrulamayı öğrendim. Hızlı sonucu hemen göstermek de modeli beklerken okuyucuya kullanılabilir bir şey sunuyor. |
| **Bazı kayıtlar tarayıcıda sessizce başarısız oluyordu.** Aynı sağlayıcıdan gelen birkaç parça yerel testte açılmadı. | Ses dosyası adresini kontrol etmenin yanında, oynatmanın okuyucuda gerçekten başladığını doğrulamayı öğrendim. Sorunlu kayıtları lisanslı arşiv kopyalarına taşıdım ve oynatma hatasını ilgili parçanın altında gösterdim. |
| **Okuma konumu farklı yerlerden değişebiliyordu.** Kaldığım sayfa, odadan gelen sayfa ve hızlı gezinme aynı okuyucuyu etkiliyordu. | Kişisel ilerlemeyi odadan gelen sayfadan ayrı tutmayı öğrendim. Eski bir PDF çiziminin geç tamamlanıp yeni sayfanın üstüne yazmasını da engelledim. |
| **Paylaşımın sınırı net olmalıydı.** Aynı kitabı okuyan kişiler birbirinin listelerini görebilmeli, PDF’ler ve notlar kişisel kalmalıydı. | Kitapları dosya parmak iziyle eşleştirmeyi ve hem liste hem kapak görseli için erişimi sunucuda kontrol etmeyi öğrendim. |

Bu projede bir özelliğin ne zaman tamamlanmış hissettirdiğini öğrendim. Okur kaldığı yere dönebiliyor, aldığı sonucun kaynağını görebiliyor ve bir şey ters giderse ne olduğunu anlayabiliyor.

## Yerelde çalıştır

**.NET 10 SDK** gerekli. Örnek okuyucu ve hızlı analiz, yapay zekâ modeli olmadan çalışır.

```bash
git clone https://github.com/erayGz/sayfa-sesi.git
cd sayfa-sesi
dotnet run --urls http://localhost:5000
```

[Sayfa Sesi’ni aç](http://localhost:5000/). Kendi PDF’ni eklemek için [My Library](http://localhost:5000/kitapligim) sayfasına git.

**Expand with AI** ve **Ask My Book** için Ollama’yı yerelde başlat ve varsayılan modelleri indir.

```bash
ollama pull qwen2.5:1.5b
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

| İsteğe bağlı ayar | Görevi |
| --- | --- |
| `Books__Model` | Bölüm analizi için kurulu başka bir model seçer. |
| `Books__QuestionModel` | Soru-cevap için kurulu başka bir model seçer. |
| `Books__GpuLayers` | Ollama’nın GPU’da çalıştıracağı katman sayısını belirler. |
| `Books__AnalysisTimeoutSeconds` | Yerel modeli bekleme süresini değiştirir. Varsayılan süre 45 saniye. |

## Mevcut sınırlar

- Metin analizi için okunabilir bir metin katmanı gerekir. Görselden oluşan PDF’ler açılıp okunabilir ve metin analizi için önce OCR gerektirir.
- Analiz ve soru-cevap, seçilen en fazla sekiz sayfayla çalışır. Model yanılabilir. Sonucu kaynak sayfaya dönerek kontrol edebilirsin.
- Katalog müziği ve YouTube için internet gerekir. Birlikte okumak için cihazların aynı sunucuya erişebilmesi gerekir.
- Müzik kaynakları ve lisansları okuyucuda görünür. PDF.js lisans bildirimleri [wwwroot/pdfjs](wwwroot/pdfjs) klasöründe bulunur.
