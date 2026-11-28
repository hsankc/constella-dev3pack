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
