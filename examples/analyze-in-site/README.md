# Constella CSV Analiz Dosyalari

Bu klasordeki CSV dosyalari uygulamaya onceden yuklenmez ve kapsul olarak seed edilmez.
Dosyalari tek tek `Veri Yukle` ekranindan secerek gercek upload endpoint'i ile analiz edebilirsin.

- `01-wellness-clean.csv`: Temiz wellness davranis verisi.
- `02-ecommerce-clean.csv`: Temiz e-ticaret islem verisi.
- `03-suspicious-corrupted.csv`: Eksik, tekrarli ve gecersiz degerler iceren riskli veri.

Uygulama ham satirlari store'a yazmaz. Analiz sonucu yalniz veri profili, privacy review,
model skoru ve commitment on izlemesi icerir.
