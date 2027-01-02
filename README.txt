ROKİ STARS — ONLAYN SERVER

Bu qovluqda hər şey var: server və oyunun özü (index.html).
Server işə düşəndən sonra LİNKİ açan hər kəs oyunu görür və həmin serverdə oynayır.

A) PULSUZ İNTERNETDƏ (Render.com)
1. github.com-da hesab aç → "New repository" → bu qovluğun İÇİNDƏKİ faylları yüklə.
2. render.com-da GitHub ilə daxil ol → New → Web Service → həmin repo.
3. Language: Node   |   Build Command: npm install   |   Start Command: npm start   |   Plan: Free
4. Deploy bitəndə https://ADIN.onrender.com linki çıxacaq. Bu linki dostlarına göndər.
   Fayl kimi açılan oyunda (və ya APK-da) server ünvanı: wss://ADIN.onrender.com
   (oyunda PLAY → Onlayn → ünvanı yaz → QOŞUL)

Pulsuz planda bilməli olduqların (Render sənədləri, 2026-12-31):
- Server özünü 10 dəqiqədən bir oyaq saxlayır (RENDER_EXTERNAL_URL); yenidən başlayanda ilk giriş təxminən 1 dəqiqə çəkə bilər.
- Server yatanda/yenidən başlayanda diskdəki məlumat silinir: gözləyən dost istəkləri itir.
  Dost siyahısı telefonda saxlanır, itmir.

B) ÖZ KOMPÜTERİNDƏ (eyni Wi-Fi)
1. nodejs.org-dan Node.js qur.
2. Bu qovluqda:  npm install   sonra   npm start
3. Telefonda brauzerdə:  http://KOMPÜTERİN-IP-Sİ:8080   (məs. http://192.168.1.5:8080)

Parametrlər (istəyə görə): PORT, ROKI_QUEUE_MS (oyunçu gözləmə vaxtı, standart 8000 ms).

AVTOMATİK YENİLƏMƏ
server.js hər 3 dəqiqədən bir bu GitHub repozitoriyasını yoxlayır, yeni versiya varsa özü götürür.
Render-də əl ilə Deploy basmaq lazım deyil (bu funksiya üçün bir dəfə deploy edildikdən sonra).
Diqqət: "main" budağına nə göndərilsə, server onu işə salır — GitHub hesabını qoruyun.
