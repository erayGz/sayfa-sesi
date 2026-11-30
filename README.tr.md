# Sayfa Sesi

[English](README.md) · Türkçe

Sayfa Sesi, roman, manga ve teknik kitaplarda müziği belirli sayfalara bağlayan yerel bir PDF okuyucusudur. Sahne analiziyle bir bölümü inceleyebilir, müziğin nerede başlamasının önerildiğini görebilir ve okurken dinleyeceğin bir liste hazırlayabilirsin.

## Neler yapabilirsin?

- Kişisel PDF kitaplığında her kitap için okuma konumunu ve sayfa notlarını kaydet. Klavye ile gezin, açık, gece ışığı ve koyu temalar arasında geçiş yap.
- Tek seferde en fazla sekiz sayfayı incele. Sahne kartında atmosferi, önerilen müzik başlangıç sayfasını ve okuyucuya dönmeni sağlayan kaynak alıntısını gör.
- Her sahne için üç katalog önerisini en fazla sekiz saniye dinle ve istediğin parçayı liste taslağına ekle. Metinde adı tanınan parçalar geçtikleri sayfada öncelik alır.
- Sayfaya bağlı çalma listeleri oluştur ve düzenle. Katalog kayıtları okuyucuda çalar. YouTube bağlantıları isteğe bağlı başlangıç saniyesiyle gömülü oynatıcıda açılır.
- Çalma listelerini aynı Sayfa Sesi kurulumunda birebir aynı PDF dosyasını ve kitap türünü seçmiş hesaplarla paylaş. Yüklenen PDF’ler hesap sahibine özel kalır.

## Yerelde çalıştır

**Gerekli** — .NET 10 SDK. **İsteğe bağlı** — Yerel yapay zekâ analizi için Ollama. Ana ekrandaki örnek okuyucuyu hesap oluşturmadan deneyebilirsin.

```bash
git clone https://github.com/erayGz/sayfa-sesi.git
cd sayfa-sesi
dotnet run --urls http://localhost:5000
```

[localhost:5000](http://localhost:5000) adresini aç. **Kitaplığım** üzerinden yerel bir hesap oluştur ve PDF yükle. **Atmosfer ve bölüm özeti** alanından sayfa aralığını seçip **Bölümü analiz et** düğmesine bas. Parçayı dinledikten sonra **Taslağa ekle** ile seçimini kaydet.

Yerel yapay zekâ analizini kullanmak için Ollama’yı başlat ve varsayılan modeli indir.

```bash
ollama pull qwen2.5:1.5b
```

Başka bir kurulu modeli `Books__Model` ile seçebilirsin. `Books__GpuLayers` GPU kullanımını, `Books__AnalysisTimeoutSeconds` analiz zaman aşımını ayarlar.

## Nasıl çalışır?

| Bileşen | Görev |
| --- | --- |
| ASP.NET Core ve C# | Okuyucuyu sunar, hesapları, PDF dosyalarını, listeleri ve sahne analizini yönetir. |
| SQLite | Yerel hesapları, kitapları, okuma konumlarını, notları, listeleri ve analizleri saklar. İlk çalıştırmada `App_Data/sayfa-sesi.db` oluşturulur. |
| PDF.js ve PdfPig | PDF sayfalarını tarayıcıda gösterir ve metin katmanını sunucuda çıkarır. |
| Ollama ve katalog sıralaması | Metni yerelde inceler. Parçaları sahne atmosferine, enerjiye, dinleme geçmişine ve müzik tercihlerine göre sıralar. |

Uygulama Türkçe arayüzlü bir yerel prototiptir. Taranmış PDF’leri analiz etmek için önce OCR gerekir. Ollama’ya erişilemezse veya sahne kaynağı doğrulanamazsa uygulama PDF alıntılarıyla kurallı analiz sunar. Model yorumları hata içerebilir. Her sahnenin kaynak sayfasına dönerek sonucu kontrol edebilirsin. Katalog müziği ve YouTube oynatma internet bağlantısı gerektirir. Müzik kaynakları ve lisansları okuyucuda, PDF.js lisans bildirimleri ise [wwwroot/pdfjs](wwwroot/pdfjs) klasöründe bulunur.
