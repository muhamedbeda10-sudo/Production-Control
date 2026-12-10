# تشغيل التطبيق ونشره

> نسخة المصنع شغالة على **سيرفر Hostinger (VPS، KVM 2، Ubuntu 24.04)** عن طريق **Coolify**: التطبيق وقاعدة البيانات (PostgreSQL) وn8n كلهم على
> نفس السيرفر، على `https://atc.bedaaps.tech`. أي merge على `master` بيتنشر لوحده، والـ migrations الجديدة بتتطبّق مع
> تشغيل النسخة الجديدة (قسم «النشر على السيرفر»). **Vercel وSupabase مبقوش مستخدمين**: فيه نسخة قديمة لسه على Vercel
> بتحوّل أي طلب لـ `atc.bedaaps.tech` وبس (`proxy.ts`).
> أول جزء تحت هو تشغيل نسخة على جهاز (localhost)، بقاعدة PostgreSQL يشير إليها `DATABASE_URL` و`DIRECT_URL` في `.env`.

## Local run — the whole app on one Windows computer (no Docker, no admin)
Production-Control + its PostgreSQL + Planning (this repo's `planner/` folder, D206): one address, http://localhost:3000, one sign-in. Planning opens at http://localhost:3000/planning/ (the first entry of the menu) — the planner itself listens on 127.0.0.1:8765 only.

What the computer needs (no admin rights):
- **Node.js** LTS (22 or newer) and **Git for Windows**.
- **PostgreSQL 16 binaries** unzipped (the EDB "zip archive" build) into `<root>\tools\pgsql` — no service, no installer.
- **Python 3.13** (python.org, "install for me only").

Folders (the defaults; change them in `local-config.bat`, made on the first run):
```
D:\BEDA\Production-Control     this repo (the planner is its planner\ folder)
D:\BEDA\tools\pgsql\bin        pg_ctl.exe, initdb.exe, psql.exe ...
D:\BEDA\tools\LibreOffice      optional: LibreOffice unzipped here (program\soffice.exe) builds the plans' Excel files instead of Excel
D:\BEDA\data\pg                the database files (made on the first run)
```
Then double-click **`Production-Control\start-local.bat`**. Each run it: pulls the latest code, starts PostgreSQL (port 5432, 127.0.0.1 only), writes `.env` once (random secrets), installs packages when `package-lock.json` changed, applies the migrations, builds when the code changed, makes the owner account once (sign-in written to `owner-login.txt`), sets Planning up once (`.venv`, packages, Nestbolt, its seed library), starts both apps in two minimized windows and opens the browser. The first run takes 10–20 minutes.

**`stop-local.bat`** stops both apps and the database; the data stays. It finds each app by the port it listens on (3000, and the planner's 8765), so a server whose window was closed is stopped too, and `start-local.bat` stops a run left from before the same way. While Planning is building a plan, a what-if or a compare, stop-local asks before it stops anything: a no leaves the app and Planning running so the build can be watched, a yes stops both; after it stops, Excel and LibreOffice copies its automation left behind are closed, and an Excel you opened yourself is not touched (`scripts/stop-local.ps1`). The AI assistant needs `ANTHROPIC_API_KEY=...` in `.env`.

(`docker-compose.yml` runs the same three on any computer with Docker: `docker compose up -d --build`, the planner built from `planner/`.)

A local-config.bat from before 09-12 may still name the old separate planner clone in `PLANNER_DIR`: start-local now always runs `planner\`, and on the first run copies the old clone's local data (`97_App\data`, `90_Plans`, `98_Backup`, only files the folder lacks) into it. The old clone can be deleted after that. **Once, on the first update past D206, run `git pull` by hand before `start-local.bat`**: cmd keeps reading a .bat by position while it runs, so a pull that changes start-local.bat under it can skip or cut lines on that run.

## بيانات جديدة بدل بيانات الجهاز الحالي؟
البيانات ليست داخل المجلّد: هي في قاعدة PostgreSQL التي يشير إليها `.env`، فنسخ المجلّد لا ينقلها.
لو عايز تبدأ نظيف على قاعدة جديدة فاضية (**ليس** قاعدة المصنع):
```
npx prisma migrate deploy
node scripts/create-owner.mjs <email> <name>
```
مفيش seed: أول ما التطبيق يشتغل على قاعدة فاضية بياخد بيانات التتبع لوحده — آخر حالة لشيت التخطيط
(`data/tracking/sheet-final-2026-12-09.json.gz`: الخطط واللوج والحضور والـ MTR لحد 09-12) — مرة واحدة.
(`npm run db:reset` بيرفض يشتغل لو الداتابيز مش على نفس الجهاز (localhost) أو `NODE_ENV=production`؛ `I_KNOW_THIS_WIPES_THE_DATABASE=1` بس اللي يعدّي ده.)

## تشغيل أثناء التطوير (اختياري)
`npm run dev` بدل build/start — أبطأ لكن يعيد التحميل تلقائيًا عند تعديل الكود.

## أسئلة شائعة
- **المنفذ 3000 مشغول؟** شغّل: `npm run start -- -p 4000` ثم افتح `http://localhost:4000`.
- **رسالة عن install scripts؟** نفّذ: `npx prisma generate` (يكفي لعمل Prisma).
- **أجهزة أخرى على نفس الشبكة تفتحه؟** `next start` (وكمان `start-local.bat`) بيسمع افتراضيًا على كل واجهات
  الشبكة، فأي جهاز على نفس الشبكة يفتحه من `http://<IP-الجهاز>:3000` (وقد تحتاج السماح في جدار الحماية). لو المطلوب
  أن يفتح من هذا الجهاز **فقط**، شغّل: `npm run start -- -H 127.0.0.1`.
- **التطبيق خلف reverse proxy (مثل nginx أو IIS)؟** ضع `TRUST_PROXY=1` في `.env` حتى
  يعتمد حدّ محاولات الدخول الخاطئة على عنوان الجهاز الحقيقي الذي يمرّره الـ proxy في
  `X-Forwarded-For`. بدون proxy موثوق اترك المتغيّر كما هو: هذه الترويسة يكتبها
  المتصفح نفسه ولا يُعتمد عليها، وتُحسب كل المحاولات على عنوان واحد مشترك (8 محاولات
  خاطئة لنفس البريد، أو 40 لكل البُرد، خلال 15 دقيقة توقف الدخول ربع ساعة).
  (على السيرفر `TRUST_PROXY=1` متظبط، لأن Traefik بتاع Coolify هو اللي قدّام التطبيق.) العنوان اللي بيتاخد هو **آخر** عنوان في
  `X-Forwarded-For` (اللي الـ proxy ضافه)، مش الأول اللي المتصفح ممكن يكتبه؛ لو فيه أكتر من proxy (CDN قدّام Traefik) حط عددهم: `TRUST_PROXY=2`.
  والـ 40 غلطة من عنوان واحد بيوقفوا بس الحسابات اللي غلطت منه: اللي ماغلطش من نفس عنوان المصنع بيدخل عادي.

---

## النشر على السيرفر (Coolify على Hostinger)
### إيه اللي على السيرفر
السيرفر فيه معالجين بس (2 vCPU)، وعليه في Coolify (`panel.bedaaps.tech`):
- **`atc-app`**: التطبيق، على `https://atc.bedaaps.tech`، بيسمع على بورت 3000، والـ health check على `/login`.
- **`atc-db`**: PostgreSQL 17، مش مفتوحة على الإنترنت. التطبيق بيكلّمها بـ `DATABASE_URL` و`DIRECT_URL`.
- **`n8n`** و**`authelia`** (صفحة الدخول قدام اللوحة وn8n، تحت).
- **Claude Code على السيرفر** (مش في Coolify): خدمة systemd اسمها `claude-rc` بتشغّل `claude remote-control` في `/srv/atc-ops` (فيه `CLAUDE.md` بأوامر الداتابيز واللوجز). بتظهر في claude.ai/code باسم **ATC Server**، وأي شغل فيها بيتنفّذ على السيرفر نفسه. بتاخد حوالي 200 ميجا رامات. إيقاف: `systemctl disable --now claude-rc`.

متغيرات `atc-app` (من Coolify → الخدمة → Environment Variables، وبعد أي تعديل → Redeploy):
| المتغير | لازمته |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | الاتصال بـ `atc-db` |
| `DB_POOL_SIZE` (اختياري) | عدد اتصالات التطبيق بالداتابيز (الافتراضي 10؛ لو `DATABASE_URL` فيه `connection_limit` هو اللي بيمشي) |
| `APP_URL` | عنوان الموقع (`https://atc.bedaaps.tech`) |
| `AI_SECRET` | تشفير الأسرار المحفوظة في الداتابيز (مفاتيح الـ push وغيرها) |
| `ANTHROPIC_API_KEY` | المساعد الذكي وقراءة الصور |
| `AUTOMATIONS_TICK_SECRET` | ساعة التطبيق (تحت) |
| `MTR_SYNC_TOKEN` | مزامنة الـ MTR كل ساعة من n8n (32 حرف أو رقم أو `-` أو `_` على الأقل). n8n بيبعته في `Authorization: Bearer …` لـ `POST /api/tracking/mtr-sync`، ونفس التوكن لـ `GET` (آخر 20 تشغيلة). من غيره العنوان بيرد 503. التفاصيل في `docs/features/23-mtr-sync.md` |
| `TRUST_PROXY=1` | علشان حدّ محاولات الدخول يشوف عنوان الجهاز الحقيقي من ورا Traefik |
| `PLANNER_INTERNAL_URL` | عنوان Planning جوه السيرفر (مثلًا `http://planner:8765`) — مش مفتوح على الإنترنت |
| `PLANNING_SHARED_KEY` | نفس المفتاح على التطبيق وعلى Planning (40 حرف عشوائي): Planning بيقرا بيه المكن والخطة الأسبوعية واللي اتقطع فعلًا على المكن (لايف، `/api/planning/actuals`). ولما يكون متسجّل، Planning مابيردّش على أي طلب من غيره (ماعدا `/api/ping` و`/api/busy`)، فشاشاته بتتفتح من التطبيق بس |
| `AI_IMPORTS=1` | **لازم.** قراية الورق بالـ AI (Read papers على الـ Plan Tracker) هي الطريقة الوحيدة لتسجيل الإنتاج (D210)، ومن غير `1` الزرار بيتقفل. كمان بيشغّل قراية ملف الخطة الأسبوعية بالـ AI (من غيره بتتستورد باليد) |

### إزاي النسخة الجديدة بتوصل: GitHub بيبني، والسيرفر بيسحب بس
لما السيرفر كان بيبني التطبيق بنفسه (`npm ci` و`next build`، حوالي 3 دقايق)، الأبلكيشن كان بيتقل جدًا وقت كل ديبلوي. دلوقتي:
1. كل merge على `master` بيشغّل `.github/workflows/deploy.yml`. ده بيبني الصورة على GitHub ويرفعها على
   `ghcr.io/muhamedbeda10-sudo/production-control`، وبيحتفظ بآخر 10 صور.
2. بعدها بيكتب فرع `deploy`. الفرع ده فيه `Dockerfile` سطر واحد: `FROM <الصورة>@<digest>`.
3. Coolify بيراقب فرع **`deploy`** (مش `master`)، فبيسحب الصورة الجاهزة ويعمل rolling update: القديم بيفضل شغال لحد ما
   الجديد يبقى healthy.
4. الكونتينر وهو بيبدأ (`scripts/docker-start.sh`) بيطبّق الـ migrations (`prisma migrate deploy`)، وبيشغّل ساعة
   التطبيق، وبعدين التطبيق.
5. علشان الصفحات متطلعش من غير تنسيق وقت التبديل:
   - ملفات الـ CSS والـ JS (`/_next/static`) بتاعة كل نسخة بتتنسخ في `uploads/_next-static` على الـ volume المشترك، والقديم
     منها بيفضل 30 يوم. كده الصفحة المفتوحة من نسخة قديمة بتلاقي ملفاتها على الكونتينر الجديد.
   - في الكام ثانية اللي الكونتينرين شغالين فيهم مع بعض، Traefik بيثبّت كل متصفح على كونتينر واحد بكوكي (`atc_srv`). ده
     في Coolify → `atc-app` → Container Labels: `traefik.http.services.https-0-<uuid>.loadbalancer.sticky.cookie.*`.
     لو اتعمل تطبيق جديد في Coolify لازم تتضاف تاني.

**Planning (`atc-planner`):** الكود في فولدر `planner/` من 09-12 (D206، كان ريبو Planning-). أي merge على `master` بيغيّر
`planner/` بيشغّل `.github/workflows/planner-image.yml`: بيبني `planner/Dockerfile` ويتأكد إن Nestbolt شغال والـ health check بيرد،
وبعدين يرفع `ghcr.io/muhamedbeda10-sudo/atc-planner:latest` و`:<sha>`. التطبيق بيتبني بس لما حاجة برا `planner/` تتغيّر، والبلانر
بيتبني بس لما `planner/` يتغيّر. Coolify → `atc-planner` بيسحب `:latest` (Redeploy). **مرة واحدة قبل أول بناء:** الـ package اتعمل
من ريبو Planning-، فلازم GitHub → Packages → `atc-planner` → Package settings → Manage Actions access → Add repository →
`Production-Control` بصلاحية Write؛ من غيرها خطوة الرفع بتفشل بـ 403 والسيرفر بيفضل على الصورة الحالية.

من الـ merge لحد ما النسخة تبقى شغالة: حوالي 5-8 دقايق. تتابعه من GitHub → Actions → Deploy، وبعده Coolify → `atc-app` → Deployments.

**الصورة Public** (زي الريبو)، فالسيرفر بيسحبها من غير تسجيل دخول. علشان كده `.dockerignore` بيشيل منها كل اللي مش لازم للتشغيل:
بيانات المصنع (`data/tracking/sheet-final-*.json.gz`، ملفات الخطط)، `tests/` وfixtures بتاعتها، `docs/`، `evals/`، ملفات `.md`، و`planner/`
(ليه صورة لوحده). الأحسن برضه تخلي الـ package Private (تحت). لو الريبو أو الـ package رجعوا Private، الديبلوي
هيفشل في سحب الصورة والنسخة الحالية هتفضل شغالة. وقتها لازم `docker login ghcr.io` على السيرفر بتوكن صلاحيته
`read:packages`، من Coolify → Servers → localhost → Terminal.

- **إعادة نشر أو رجوع لنسخة أقدم:** GitHub → Actions → Deploy → Run workflow، واختار الفرع أو التاج. أو من Coolify:
  Deployments → Rollback لصورة موجودة على السيرفر.
- تغييرات ملفات `.md` لوحدها مش بتعمل ديبلوي.
- **الـ logs:** Coolify → `atc-app` → Logs. أخطاء المساعد الذكي وقراءة الصور بتتكتب هناك بالتفاصيل (الشاشة بتقول رسالة
  عامة بس)، وكمان في جدول `AiUsage` (عمود `error`).
- الـ CI على GitHub (lint وtypes وtests) بيراجع الـ PRs اللي على `master` واللي بيتدفع على `master` بس (`.github/workflows/ci.yml`). مفيش حاجة بتشتغل لـ `dev`: قبل أي merge على `dev` شغّل `npx tsc --noEmit` و`npx eslint` و`npx vitest run` بنفسك.
- **قفل الأرقام (H5):** بعد أي ديبلوي بيلمس محرك الأرقام، من جلسة ATC Server: صدّر مدخلات التتبع (read-only) كـ
  `{meta, rows}`:
  `psql -At -c "select json_build_object('meta',(select json_build_object('rd',rd,'shift',shift,'mtrError',\"mtrError\") from \"TrackMeta\" where id=1),'rows',(select json_agg(json_build_object('tab',tab,'rowNo',\"rowNo\",'cells',cells,'origin',origin,'voidedAt',\"voidedAt\") order by tab,\"rowNo\") from \"TrackRow\"))" | gzip > in.json.gz`
  (كل الصفوف مع `origin` و`voidedAt`: الأداة بتعدّ زي التطبيق بالظبط، `fromRows`: صفوف `sheet-gone` = صفوف MTR اتشالت من شيت الـ MTR، محفوظة بس مش بتتعدّ، D224؛ والصف الملغي بيتقري فاضي، D223)
  وبعدين `docker cp in.json.gz <atc-app>:/tmp/in.json.gz && docker exec <atc-app> node scripts/dist/tracking-number-lock.mjs /tmp/in.json.gz --reference`
  لازم يطلع `number lock: identical`. أي فرق = الديبلوي يرجع (Rollback). تصدير 10-12 قبل H5: `/srv/atc-ops/exports/track-inputs-live-20261210T0441Z.json.gz`.

### النسخ الاحتياطي للداتابيز
Coolify بياخد نسخة من قاعدة `atc` كل يوم الساعة 2 الفجر بتوقيت السيرفر (UTC، يعني 4 أو 5 الفجر بتوقيت القاهرة)، وبيحتفظ بآخر 14 نسخة **على
نفس السيرفر**. تشوفها وترجّع منها من Coolify → `atc-db` → Backups.
- **قبل أي ديبلوي فيه migration جديدة** (فولدر جديد تحت `prisma/migrations/`): خد نسخة بإيدك الأول من Coolify → `atc-db` →
  Backups → Backup now. الكونتينر بيطبّق الـ migration لوحده وهو بيبدأ، ومفيش رجوع للـ schema: الـ Rollback في Coolify
  بيرجّع الصورة بس، مش الداتابيز. علشان كده أي migration بتشيل أو بتغيّر اسم عمود أو جدول بتتعمل على مرحلتين
  (expand/contract): الأول تضيف وتنقل، وبعد ما النسخة الجديدة تثبت تشيل في ديبلوي تاني (audit DATA-8).
- **السيرفر مش بيعمل seed لنفسه:** ملف حالة الشيت الأخيرة (`data/tracking/sheet-final-*.json.gz`) مش في الصورة (`.dockerignore`،
  بيانات المصنع). سيرفر جديد بداتابيز فاضية بيبدأ من غير مدخلات تتبع: رجّع نسخة من الداتابيز (Backups) قبل ما حد يسجّل ورق.
- النسخ دي مش هتنفع لو السيرفر نفسه وقع أو اتمسح. لنسخة برّه السيرفر: Coolify → S3 Storages ضيف مخزن (أي خدمة متوافقة
  مع S3)، وبعدين فعّل **Save to S3** في إعداد الـ backup.

## تخزين الصور والملفات
الصور الشخصية (وصور ملاحظات الورش القديمة) بتتخزن على السيرفر في `/app/uploads` جوّه الكونتينر. الفولدر ده متركّب على
volume دائم في Coolify (اسمه بينتهي بـ `atc-uploads`)، فالملفات مش بتضيع مع الديبلوي. بتتفتح من خلال الأبلكيشن بس بعد تسجيل الدخول.
- لو اتعمل تطبيق جديد في Coolify، لازم تضيف الـ volume ده (Persistent Storage → mount path `/app/uploads`) قبل أول رفع ملفات،
  وإلا الملفات هتتمسح مع كل ديبلوي.
- الملفات دي **مش** داخلة في نسخ الداتابيز الاحتياطية.
- Vercel Blob مبقاش مستخدم خالص (الكود اتشال). أي صورة قديمة متسجلة بعنوان Blob (`/files/…` أو `https://…blob.vercel-storage.com`)
  مش بتتفتح، وبيظهر مكانها حروف اسم الشخص لحد ما يرفع صورة جديدة.

## المساعد الذكي وساعة التطبيق (مرة واحدة، من صاحب الأبلكيشن)
### مفتاح Claude (المساعد الذكي)
المفتاح بيتحط على السيرفر بس، مش من الأبلكيشن: متغير `ANTHROPIC_API_KEY` (بيبدأ بـ `sk-ant-`).
- **Coolify:** `atc-app` → Environment Variables → `ANTHROPIC_API_KEY` → Redeploy.
- **محلي:** في ملف `.env` جنب المشروع.
بعدها افتح **AI assistant settings** ودوس **Test** — لازم يبان «Set on the server». من غيره المساعد مقفول للكل.

### ساعة التطبيق
على السيرفر الساعة شغالة جوّه الكونتينر نفسه: `scripts/server-clock.mjs` بينادي `/api/automations/tick` مرة كل ساعة (الدقيقة 7)،
والتطبيق بيمسح اللي خلصت مدته: الجلسات المنتهية، رسايل الـ Inbox القديمة، وملفات المساعد القديمة.
محتاج متغير `AUTOMATIONS_TICK_SECRET` (32 حرف أو رقم أو `-` أو `_` على الأقل)، ومفيش حاجة تانية تتظبط.
- لو المتغير مش موجود، التنظيف بيحصل بس وفيه صفحة من الأبلكيشن مفتوحة في مكان ما، والـ logs بتقول كده أول ما الكونتينر يبدأ.

### صفحة الدخول قدام n8n ولوحة Coolify (Authelia)
قدام `panel.bedaaps.tech` و`n8n.bedaaps.tech` فيه صفحة دخول **Authelia** على `https://auth.bedaaps.tech`: يوزر `beda` وباسورد، وبعدهم كود التحقق بخطوتين (TOTP من تطبيق زي Google Authenticator). كده صفحات الدخول بتاعتهم مش مكشوفة على الإنترنت، وجوجل ما يعلّمش عليها كصفحات خادعة.
- **فين:** خدمة `authelia` في مشروع ATC (الصورة `authelia/authelia:4.39.13`). إعداداتها وقاعدة اليوزرز والأسرار في `/data/authelia` على السيرفر، والـ routers والـ middleware (`authelia-fwd`، forwardAuth) في الـ labels بتاعتها.
- **اللوحة:** router `panel-sso` عليه Authelia، ومستثنى منه `/app` (التحديثات اللحظية). و`panel-sso-open` بيسيب `/api` و`/webhooks` مفتوحين، علشان API بتاع Coolify والنشر التلقائي من GitHub، و`panel-sso-term` للترمينال (`/terminal/ws`).
- **n8n:** router `n8n-sso` عليه Authelia، و`n8n-sso-open` بيسيب `/webhook*` و`/api/` و`/form` و`/healthz` مفتوحة، لأنها محمية بمفاتيحها.
- **لو فقدت الموبايل اللي عليه الكود أو نسيت الباسورد:** من جلسة **ATC Server** اطلب تصفير الـ TOTP أو تغيير الباسورد (الملفات في `/data/authelia`).
- **لو خدمة `authelia` وقفت:** اللوحة وn8n مش هيفتحوا (الـ forwardAuth مش هيلاقي حد يرد). شغّلها تاني من جلسة **ATC Server** (`docker start` للكونتينر) أو من الـ API بتاع Coolify (`POST /api/v1/services/<uuid>/start`)، لأن `/api` مفتوح. لو الخدمة اتمسحت، الـ routers بتتمسح معاها واللوحة بترجع تشتغل من غير حماية.

### الإشعارات على الموبايل
مافيش حاجة تتظبط: مفاتيح الـ push بتتعمل لوحدها أول مرة وبتتحفظ مشفّرة. كل واحد بيفعّلها لنفسه على كل
جهاز من **الجرس 🔔 → Turn on notifications**. على الآيفون: Share → Add to Home Screen الأول، وبعدين يفتح
الأبلكيشن من الأيقونة ويفعّلها من هناك.
- لو اتغيّر `AI_SECRET` (أو باسورد الداتابيز من غير `AI_SECRET`) المفاتيح بتتعمل من جديد وكل واحد بيفعّل
  الإشعارات تاني.
- اختياري: `PUSH_SUBJECT` (مثلاً `mailto:it@company.com`) — العنوان اللي خدمات الـ push تكلّمه لو فيه مشكلة؛
  من غيره بيستخدم عنوان الموقع.
