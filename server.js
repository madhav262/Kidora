require("dotenv").config();
const express=require("express"), cors=require("cors"), jwt=require("jsonwebtoken"), Database=require("better-sqlite3"), crypto=require("crypto"), path=require("path");
const app=express(), db=new Database(process.env.DB_FILE||"./kidora.sqlite");
const JWT=process.env.JWT_SECRET||"local-demo-secret-change-before-deploy", DEVICE=process.env.DEVICE_INGEST_KEY||"local-device-secret";
app.use(cors()); app.use(express.json()); app.use(express.static(path.join(__dirname,"public"))); db.pragma("journal_mode=WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS schools(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS buses(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,registration_no TEXT NOT NULL,label TEXT NOT NULL,device_imei TEXT,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,name TEXT NOT NULL,class_name TEXT,parent_user_id TEXT,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS rfid_cards(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,student_id TEXT NOT NULL,card_uid TEXT UNIQUE NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS routes(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,name TEXT NOT NULL,start_label TEXT,end_label TEXT);
CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,bus_id TEXT NOT NULL,route_id TEXT,driver_user_id TEXT,status TEXT NOT NULL,started_at TEXT,ended_at TEXT);
CREATE TABLE IF NOT EXISTS gps_points(id INTEGER PRIMARY KEY AUTOINCREMENT,school_id TEXT NOT NULL,bus_id TEXT NOT NULL,trip_id TEXT,latitude REAL NOT NULL,longitude REAL NOT NULL,speed_kph REAL,recorded_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS gps_latest ON gps_points(bus_id,recorded_at DESC);
CREATE TABLE IF NOT EXISTS attendance(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,student_id TEXT NOT NULL,trip_id TEXT,event_type TEXT NOT NULL,source TEXT NOT NULL,event_at TEXT NOT NULL,card_uid TEXT);
CREATE TABLE IF NOT EXISTS announcements(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,audience TEXT DEFAULT 'all',created_at TEXT NOT NULL);
`);
const hash=s=>crypto.createHash("sha256").update(String(s)).digest("hex"), uid=()=>crypto.randomUUID(), iso=()=>new Date().toISOString();
if(!db.prepare("SELECT id FROM schools LIMIT 1").get()){
 db.prepare("INSERT INTO schools VALUES(?,?)").run("school-demo","KIDORA Demo School");
 db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?)").run("admin-demo","school-demo","Demo Admin","admin@kidora.demo",hash("Kidora@123"),"school_admin");
 db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?)").run("parent-demo","school-demo","Demo Parent","parent@kidora.demo",hash("Kidora@123"),"parent");
 db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?)").run("driver-demo","school-demo","Demo Driver","driver@kidora.demo",hash("Kidora@123"),"driver");
 db.prepare("INSERT INTO buses(id,school_id,registration_no,label,device_imei) VALUES(?,?,?,?,?)").run("bus-101","school-demo","DL01AB1234","KID-101","DEMO-IMEI-101");
 db.prepare("INSERT INTO routes VALUES(?,?,?,?,?)").run("route-1","school-demo","Rohini to School","Rohini","KIDORA Demo School");
 db.prepare("INSERT INTO students VALUES(?,?,?,?,?,?)").run("student-1","school-demo","Aarav Sharma","Class 4-A","parent-demo",1);
 db.prepare("INSERT INTO rfid_cards VALUES(?,?,?,?,?)").run("rfid-1","school-demo","student-1","KIDORA-CARD-001",1);
 db.prepare("INSERT INTO trips VALUES(?,?,?,?,?,?,?,?)").run("trip-1","school-demo","bus-101","route-1","driver-demo","on_route",iso(),null);
 db.prepare("INSERT INTO announcements VALUES(?,?,?,?,?,?)").run("notice-1","school-demo","Welcome to KIDORA","This is your school's transport advisory window. Demo notice.","all",iso());
}
function auth(req,res,next){try{const t=(req.headers.authorization||"").replace(/^Bearer\\s+/i,"");req.user=jwt.verify(t,JWT);next()}catch{res.status(401).json({error:"Please sign in"})}}
function allow(...roles){return(req,res,next)=>roles.includes(req.user.role)?next():res.status(403).json({error:"Not allowed"})}
const sid=req=>req.user.schoolId;
app.get("/api/health",(q,s)=>s.json({ok:true,app:"KIDORA"}));
app.post("/api/auth/login",(q,s)=>{const {email,password}=q.body||{};const u=db.prepare("SELECT * FROM users WHERE email=? AND password_hash=?").get(email,hash(password||""));if(!u)return s.status(401).json({error:"Email or password incorrect"});const token=jwt.sign({userId:u.id,schoolId:u.school_id,role:u.role,name:u.name},JWT,{expiresIn:"8h"});s.json({token,user:{name:u.name,role:u.role,schoolId:u.school_id}})});
app.get("/api/me",auth,(q,s)=>s.json(q.user));
app.get("/api/dashboard",auth,(q,s)=>{const school=sid(q);s.json({buses:db.prepare("SELECT id,label,registration_no FROM buses WHERE school_id=? AND active=1").all(school),students:db.prepare("SELECT id,name,class_name FROM students WHERE school_id=? AND active=1").all(school),trips:db.prepare("SELECT t.id,t.status,b.label,r.name route_name FROM trips t JOIN buses b ON b.id=t.bus_id LEFT JOIN routes r ON r.id=t.route_id WHERE t.school_id=?").all(school),attendance:db.prepare("SELECT a.*,s.name student_name FROM attendance a JOIN students s ON s.id=a.student_id WHERE a.school_id=? ORDER BY event_at DESC LIMIT 30").all(school),notices:db.prepare("SELECT * FROM announcements WHERE school_id=? ORDER BY created_at DESC").all(school)})});
app.get("/api/buses/:id/location",auth,(q,s)=>{const b=db.prepare("SELECT id FROM buses WHERE id=? AND school_id=?").get(q.params.id,sid(q));if(!b)return s.status(404).json({error:"Bus not found"});s.json(db.prepare("SELECT latitude,longitude,speed_kph,recorded_at FROM gps_points WHERE bus_id=? ORDER BY recorded_at DESC LIMIT 1").get(b.id)||null)});
app.post("/api/attendance/manual",auth,allow("school_admin","transport_manager","driver"),(q,s)=>{const {studentId,eventType}=q.body||{};if(!["boarded","dropped","manual_absent","manual_present"].includes(eventType))return s.status(400).json({error:"Invalid attendance type"});const st=db.prepare("SELECT id FROM students WHERE id=? AND school_id=?").get(studentId,sid(q));if(!st)return s.status(404).json({error:"Student not found"});db.prepare("INSERT INTO attendance VALUES(?,?,?,?,?,?,?,?)").run(uid(),sid(q),studentId,"trip-1",eventType,"driver",iso(),null);s.json({ok:true})});
app.post("/api/announcements",auth,allow("school_admin","transport_manager"),(q,s)=>{const {title,body}=q.body||{};if(!title||!body)return s.status(400).json({error:"Title and message required"});db.prepare("INSERT INTO announcements VALUES(?,?,?,?,?,?)").run(uid(),sid(q),title,body,"all",iso());s.json({ok:true})});
app.post("/api/device/gps",(q,s)=>{if(q.headers["x-device-key"]!==DEVICE)return s.status(401).json({error:"Device authentication failed"});const {imei,latitude,longitude,speedKph}=q.body||{};if(!imei||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude < -90||latitude>90||longitude < -180||longitude>180)return s.status(400).json({error:"Invalid GPS payload"});const b=db.prepare("SELECT * FROM buses WHERE device_imei=? AND active=1").get(String(imei));if(!b)return s.status(404).json({error:"Device not registered"});db.prepare("INSERT INTO gps_points(school_id,bus_id,trip_id,latitude,longitude,speed_kph,recorded_at) VALUES(?,?,?,?,?,?,?)").run(b.school_id,b.id,"trip-1",latitude,longitude,Number.isFinite(speedKph)?speedKph:null,iso());s.status(202).json({accepted:true})});
app.post("/api/device/rfid",(q,s)=>{if(q.headers["x-device-key"]!==DEVICE)return s.status(401).json({error:"Device authentication failed"});const {cardUid,eventType}=q.body||{};if(!["boarded","dropped"].includes(eventType))return s.status(400).json({error:"Invalid RFID event"});const c=db.prepare("SELECT * FROM rfid_cards WHERE card_uid=? AND active=1").get(String(cardUid));if(!c)return s.status(404).json({error:"Card not registered"});db.prepare("INSERT INTO attendance VALUES(?,?,?,?,?,?,?,?)").run(uid(),c.school_id,c.student_id,"trip-1",eventType,"rfid",iso(),cardUid);s.status(201).json({accepted:true})});
app.listen(process.env.PORT||3000,()=>console.log("KIDORA running on port "+(process.env.PORT||3000)));
