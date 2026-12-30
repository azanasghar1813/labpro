# LabPro | Windows par local testing

Project folder mein Start-Web-Demo.cmd double-click karein. Terminal khula rakhein. Demo ready ho to http://localhost:4000 kholein. Demo login admin / admin hai. Sirf fake names aur numbers use karein. Band karne ke liye Ctrl+C. Demo ka MySQL data Windows temp folder labpro-demo-v101 mein rehta hai. Demo par physical sending aur printing disabled hain.

1. New Patient mein ek dummy patient aur CBC select karein. Doosra CBC pehle ko replace kare. Bill par single rate hona chahiye.
2. Booking save karke case ID note karein. Same phone se ek aur patient banayein. Dono MRN alag hon.
3. Phlebotomy mein Collect, Reject with reason, Recollect aur Receive check karein.
4. Results mein ek parameter save karein. Incomplete report release nahi honi chahiye. Baqi fields synthetic test values se fill karein.
5. Verify mein Review aur Verify and release karein. Report aur PDF dekhein. Released result edit block hona chahiye.
6. Search mein original paid, balance aur dues compare karein. Kisi real patient ko message na bhejein.

## Rebuild

Build-LabPro.cmd double-click karein. Is PC par installed dependencies, Flutter, Android SDK, MySQL 8.0 aur Node required hain. Agar kisi ek build ko alag chalana ho to project root ke terminal mein commands separately chalayein.

~~~powershell
Push-Location web/frontend
npm.cmd run build
Pop-Location
Push-Location mobile-app
flutter build apk --release --dart-define=API_BASE_URL=https://labpro-3713.onrender.com
Pop-Location
Push-Location offline-pc-app/labpro-agent
npm.cmd run build:exe -- --publish never
Pop-Location
Push-Location offline-pc-app/whatsapp-agent
npm.cmd run build:exe -- --publish never
Pop-Location
node scripts/agent-smoke.cjs
node scripts/stage-release.cjs
~~~

## Real devices

Android login screen par API Base URL https://labpro-3713.onrender.com hai. Ye hosted API hai. Demo PC ka localhost phone par alag hota hai. Real data use karne se pehle hosted backend aur database migrations match karein.

Offline & Print EXE mein MySQL server included nahi. Pehle separate local database aur database user banayein. offline-pc-app/labpro-agent/.env.example ko %APPDATA%/LabPro Agent/.env ke liye template use karein. Actual credentials aur unique PC code, MRN range aur JWT secret set karein. Backend migration run karne se pehle DB_HOST, DB_USER, DB_PASSWORD, DB_NAME aur DB_SSL explicitly local database ke liye configure karein. Existing web/backend/.env remote database ki taraf point karti hai. Production par seed na karein. Local printer status http://127.0.0.1:59160/health aur offline API http://127.0.0.1:4001/health check karein.

WhatsApp setup ke liye offline-pc-app/whatsapp-agent/.env.example dekhein. Settings %APPDATA%/LabPro WhatsApp Agent/.env mein rakhein. Default Business provider ko Meta credentials chahiye. Optional web mode ko QR pairing chahiye. Status http://127.0.0.1:3001/status par check karein. Credentials R2 par upload na karein.

R2_Bucket local staging folder hai. Release publish karne ke liye pehle manifest ki teen files aur phir manifest.json upload karein. Public manifest aur downloaded hashes match karein. APK project ke existing debug signing configuration se build hoti hai. Windows EXEs code-signing certificate ke baghair banti hain.
