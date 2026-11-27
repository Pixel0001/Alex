# Dezbatere școlară – IPLT „Gheorghe Asachi”

Next.js + Prisma + MongoDB. Cronometrul și voturile sunt partajate live între toate dispozitivele.

## Pornire

1. Creează un cluster MongoDB Atlas (gratuit) și copiază connection string-ul.
2. Creează `.env` (vezi `.env.example`):
   ```
   DATABASE_URL="mongodb+srv://utilizator:parola@cluster.mongodb.net/asachi_debate"
   ADMIN_KEY="cheia-organizatorului"
   SCORE_KEY="cheia-pentru-scor"
   ```
3. `npm install` (rulează `prisma generate`), apoi `npm run db:push` (creează colecția în MongoDB).
4. `npm run dev` sau `npm run build && npm start`.

Fără `DATABASE_URL`, în dezvoltare aplicația folosește memorie locală (doar pentru test).
În producție (ex. Vercel) setează aceleași variabile de mediu.

## Utilizare

- Elevii/profesorii deschid pagina; cronometrul și butoanele se sincronizează singure.
- Organizatorul ține apăsat logo-ul 10 secunde (`HOLD_SECONDS` în `app/config.ts`) și introduce cheia:
  - `ADMIN_KEY` → panou cu scor + control cronometru (pornește, pauză, reia, resetează, ±timp, durata rundei, rundă nouă).
  - `SCORE_KEY` → doar scorul live.
- Moțiunea și numele participanților se editează în `app/config.ts`.
