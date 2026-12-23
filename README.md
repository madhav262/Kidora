# KIDORA app prototype

## Run
Requires Node.js 20+.

```bash
npm install
cp .env.example .env
# Set unique long JWT_SECRET and DEVICE_INGEST_KEY values
npm start
```

Open http://localhost:3000

## Demo accounts
All use password `Kidora@123`:
- Admin: admin@kidora.demo
- Parent: parent@kidora.demo
- Driver: driver@kidora.demo

## Demo device data
Use the GPS/RFID device gateway with `x-device-key` equal to `DEVICE_INGEST_KEY` from `.env`.

GPS:
```bash
curl -X POST http://localhost:3000/api/device/gps -H "Content-Type: application/json" -H "x-device-key: YOUR_DEVICE_KEY" -d '{"imei":"DEMO-IMEI-101","latitude":28.7041,"longitude":77.1025,"speedKph":22}'
```

RFID:
```bash
curl -X POST http://localhost:3000/api/device/rfid -H "Content-Type: application/json" -H "x-device-key: YOUR_DEVICE_KEY" -d '{"cardUid":"KIDORA-CARD-001","eventType":"boarded"}'
```

## Important
This is a runnable MVP prototype, not a production deployment. GPS hardware protocol, actual RFID reader integration, push notifications, live socket updates, route geofences/ETA, parent-child authorization, PostgreSQL migration, tenant row-level security, consent, audit logging and security review must be completed before real school/student use. The demo uses SQLite and sample data. Do not use demo passwords or secrets in production.
