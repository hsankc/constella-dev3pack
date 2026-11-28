# İlerleme / Progress

Codex her aşamadan sonra buraya kısa not ekler. En yeni not en altta.

## 28 Kasım 2026, 16:00 — Başlangıç
- Repo açıldı. Codex, Constella'yı Solana'ya taşımaya başlıyor.

## P1 · Kaynak envanteri
- Takip edilen dosyalardan eklenti, demo mağaza, görseller, model, örnekler ve zincirden bağımsız uygulama kodu aktarıldı.
- Program temasları: Rust çalışma alanı ve kilidi, kayıt programı, birim testleri, anlık görüntüler, derlenmiş program, dağıtım ve taahhüt girdileri.
- İstemci temasları: App, API istemcisi, türler, ağ ayarları, cüzdan ve bakiye kancaları, ödeme imzası. Sunucu: config, API rotaları, zincir servisi, agents, capsules, dossiers, insights, payments, payouts, privacy ve özel ödeme adaptörü.
- Diğer temaslar: paket tanımı ve kilidi, API duman testi, README, eski mimari, aşama, demo ve teslim belgeleri. Sırada Anchor programı var.

## P2 · Program
- Anchor 1.2.2 programı ve IDL derlendi. Kayıt, operatör yetkisi, iptal, erişim ve 85/10/kalan payları PDA hesaplarında tutuluyor.
- LiteSVM testi geçti: geçerli işlem, yanlış imzalayan, yinelenen kayıt/erişim, düşük ödeme ve hatalı Poseidon taahhüdü sınandı.

## P3 · Devnet dağıtım engeli
- Program 254.248 bayt. RPC ölçümünde program verisi kirası 1,292458680 SOL; tampon kirası 1,292418040 SOL. Cüzdan bakiyesi 3,051053739 SOL.
- CLI cüzdanı için dosya okuma izni reddedildi (EPERM). Operatöre 0,2 SOL gönderilemedi; dağıtım ve Config imzası yok.
- Anahtarlar keys/ altında yerelde üretildi. Yavaşlatılmış tampon yükleyicisi hazır; istemci, API ve arayüz çalışmaları sürüyor.

## P4 · İstemci ve API
- IDL’den Codama istemcisi üretildi. API kayıt imzasını ve devnet hesabını denetliyor; operatör erişim ve pay kaydını aynı işlemde yazıyor.
- Sipariş ve makbuzlar SQLite içinde tutuluyor. Ödeme denetimi alıcı imzası, hazine, lamport, zaman aralığı, memo ve imzanın tekrar kullanımını kapsıyor. Canlı ödeme testi dağıtıma bağlı.

## P5 · Arayüz ve eklenti
- Katkıcı kaydı ve SOL ödemesi Wallet Standard imzasına bağlandı. Yerel API, eklenti içe aktarımı ve DEMO mağazası çalışıyor.
- Chrome’da giriş sayfası ve TR/EN geçişi kontrol edildi. Mevcut hizmetle çakışmayı önlemek için arayüz 5183, API 8797 portunda.

## P6 · Yayın ve belgeler
- Pages taban yolu ve Actions iş akışı, İngilizce README, hesap/işlem mimarisi ve üç dakikadan kısa Türkçe demo metni eklendi.
- Dağıtım beklediği için program adresi hedef olarak gösteriliyor; canlı işlem bağlantısı henüz yok.

## 28 Kasım 16:40 · Devnet dağıtımı tamam (Claude)
- Program devnet'te canlı: `2KdfdPVXn4pjwe6odJuq7U17PjFHPsy5C2xbEhbrpA5M`. [Deploy işlemi](https://explorer.solana.com/tx/hQUApE2wYzm1dktfxEjhkinGAneD8kV3hLqVnHLHWG2sCnVUrBFRgyjsRbk4wMo4VvvU2wdPBVYfjiFW4eAy9dC?cluster=devnet), [Config oluşturma](https://explorer.solana.com/tx/2N1YCfpXPdRuUGgBCgHa2JkodmvuobG29AnP7zoVkWqKrj8DWowAbyDSea5LLDz8D52xPMMJ8KipBTfguEVfH4zN?cluster=devnet).
- Yüklenen baytlar yerel derlemeyle birebir doğrulandı. Config PDA: `G9P275mfCLWpEkyZ24WLLwkYchov33WiqsYFVNEzCrvM`, operatör: `92LK7egX6oDQxH3wXjQZdADwe52aW2GfNok2H6HoD9Vj`.
- Yükleyicide preflight kapatıldı (genel RPC "blockhash not found" veriyordu). `npm run build` geçiyor.
- Sırada: canlı akış testi (cüzdan, kayıt, ödeme), Pages yayını, Codex kotası 18:44'te yenilenince kalan testler.

## 28 Kasım 17:10 · Uçtan uca devnet akışı geçti (Claude)
- `npm run devnet:flow` gerçek işlemlerle tamamlandı: katkıcı kaydı, alıcı SOL ödemesi, lisanslı raporun açılması, erişim izni ve pay kaydı.
- Örnek işlemler: [kayıt](https://explorer.solana.com/tx/4XXGvCPUWBphKAuzBENnaAeNaMpHJxAdT435HQwmukKEuFkRwtT7g72Nir2RbktkdZahdWtFbHgjfnQaRpVVKfSp?cluster=devnet), [ödeme](https://explorer.solana.com/tx/4pk96gpzCvcxRzcabgAtZECZp7Av6UB3XYpT5cq6NrssMc1n8ZXCikRCzUNtLhMsfoS7mR7z9FWLnjcc8B9Vhv86?cluster=devnet), [erişim ve pay](https://explorer.solana.com/tx/3mcmAUhJxePtLiiy2Nby94UdquNqCDw4WkZ7x3CetDdDR59zX3z6SRKKjY77yfW3GWaSJnJM8jES3jobBq44PVt6?cluster=devnet).
- Genel devnet RPC sık 429 veriyor; sunucuya 429'da bekleyip tekrar deneyen bir katman eklendi (`server/services/rpc-retry.ts`).
- Not: GitHub Pages'te API yok, orada sadece arayüz görünür. Tam akış için yerelde `npm run dev:all`.
