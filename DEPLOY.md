# تشغيل التطبيق ونشره

> نسخة المصنع شغالة على **سيرفر Hostinger (VPS، KVM 2، Ubuntu 24.04)** عن طريق **Coolify**: التطبيق وقاعدة البيانات (PostgreSQL) وn8n كلهم على
> نفس السيرفر، على `https://atc.bedaaps.tech`. أي merge على `master` بيتنشر لوحده (GitHub بيبني وبيطلب Redeploy من Coolify، ADR 0040)، والـ migrations الجديدة بتتطبّق مع
> تشغيل النسخة الجديدة (قسم «النشر على السيرفر»). **Vercel وSupabase مبقوش مستخدمين**: فيه نسخة قديمة لسه على Vercel
> بتحوّل أي طلب لـ `atc.bedaaps.tech` وبس (`proxy.ts`).
> مفيش تشغيل محلي للمصنع (Beda 10-12): التطبيق والمخطط على السيرفر بس. أول جزء تحت للمطوّر بس: نسخة على جهازه بقاعدة PostgreSQL خاصة بيه
> (`DATABASE_URL` و`DIRECT_URL` في `.env`)، مش قاعدة المصنع.

## قاعدة بيانات للتطوير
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
- **أجهزة أخرى على نفس الشبكة تفتحه؟** `next start` بيسمع افتراضيًا على كل واجهات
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
| `AUTOMATIONS_TICK_SECRET` | ساعة التطبيق (تحت) |
| `MTR_SYNC_TOKEN` | مزامنة الـ MTR كل ساعة من n8n (32 حرف أو رقم أو `-` أو `_` على الأقل). n8n بيبعته في `Authorization: Bearer …` لـ `POST /api/tracking/mtr-sync`، ونفس التوكن لـ `GET` (آخر 20 تشغيلة). من غيره العنوان بيرد 503. التفاصيل في `docs/features/23-mtr-sync.md` |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` | ورق الشيفتات على رقم واتساب المصنع (ADR 0079): التوكن الدائم من System user، والـ App secret من Meta، ورقم الـ Phone number ID، وكلمة التحقق (32 حرف أو رقم أو `-` أو `_` على الأقل) اللي بتتكتب في إعداد الـ webhook (`https://atc.bedaaps.tech/api/whatsapp`). من غيرهم العنوان بيرد 404. الخطوات في `docs/features/whatsapp.md` |
| `WHATSAPP_INBOUND_KEY` | مفتاح الجسر بين هرمز والتطبيق (ADR 0079، رقم بيدا الشخصي لحد ما يبقى فيه رقم للمصنع): نفس القيمة في `.env` بتاع هرمز. من غيره `/api/whatsapp/relay` بيرد 404 |
| `TRUST_PROXY=1` | علشان حدّ محاولات الدخول يشوف عنوان الجهاز الحقيقي من ورا Traefik |

مفيش AI بيقرا ملفات جوه التطبيق من 13-12 (ADR 0077، #591): Record papers بتتكتب بالإيد، وملف الخطة بيدخل بشكله. الـ flag **AI reads files** اتشالت (migration `20261221093000_no_ai_imports_flag`)، و`AI_IMPORTS` ممكن يتشال من Coolify.

### إزاي النسخة الجديدة بتوصل: GitHub بيبني، والسيرفر بيسحب بس
لما السيرفر كان بيبني التطبيق بنفسه (`npm ci` و`next build`، حوالي 3 دقايق)، الأبلكيشن كان بيتقل جدًا وقت كل ديبلوي. دلوقتي:
1. كل merge على `master` بيشغّل `.github/workflows/deploy.yml`. ده بيبني الصورة على GitHub ويرفعها على
   `ghcr.io/muhamedbeda10-sudo/production-control`، وبيحتفظ بآخر 10 صور.
2. بعدها بيكتب فرع `deploy` (سجل بس، Coolify مش بيقراه). الفرع ده فيه `Dockerfile` سطر واحد: `FROM <الصورة>@<digest>`.
3. **الـ Redeploy لوحده (ADR 0040):** `atc-app` في Coolify متسجّل كصورة جاهزة (`ghcr.io/muhamedbeda10-sudo/production-control:latest`)
   مش مربوطة بـ Git، فمفيش webhook يحرّكه. علشان كده آخر خطوة في الـ workflow (`scripts/coolify-deploy.sh`) بتنادي
   `POST https://panel.bedaaps.tech/api/v1/deploy?uuid=<atc-app>` (زي زرار **Redeploy** بالظبط) بتوكن صلاحيته **deploy بس**،
   وبعدين تستنى لحد 15 دقيقة لحد ما `https://atc.bedaaps.tech/api/version` يرجّع الـ commit بتاع `master`؛ لو ماحصلش الـ run بيبقى أحمر.
   Coolify بيسحب الصورة ويعمل rolling update: القديم بيفضل شغال لحد ما الجديد يبقى healthy.
   **الإعداد (مرة واحدة، صاحب السيرفر):**
   1. Coolify → Settings → Advanced → **API Access** شغّال.
   2. Coolify → Keys & Tokens → API tokens → توكن جديد صلاحيته **deploy** بس (شيل علامة read).
   3. GitHub → Settings → Secrets and variables → Actions: Secret `COOLIFY_TOKEN` = التوكن؛ Variables: `COOLIFY_URL` = `https://panel.bedaaps.tech`،
      `COOLIFY_APP_UUID` و`COOLIFY_PLANNER_UUID` = الـ uuid بتاع كل تطبيق (من عنوانه في Coolify أو تاب Webhooks بتاعه).
   من غير التوكن أو الـ uuid الخطوة بتكتب تحذير والـ run بيفضل أخضر، والـ Redeploy بالإيد زي الأول (Coolify → `atc-app` → **Redeploy**).
   لو التوكن اتسرّب: امسحه من Coolify واعمل غيره وحدّث الـ secret؛ أقصى حاجة يعملها إنه يعيد نشر نفس الصور.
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
وبعدين يرفع `ghcr.io/muhamedbeda10-sudo/atc-planner:latest` و`:<sha>`. **مرة واحدة لكل شجرة (ADR 0051):** الـ PR بتاع النشر بيبني الصورة ويختبرها ويرفعها
باسم `:tree-<key>` بس (مش `:latest`)، وبعد الميرج `master` لو لقى نفس الـ tag لنفس محتوى `planner/` بيدّيها `:<sha>` و`:latest` في ثواني من غير ما يبنيها تاني؛ لو ملقاهاش بيبني زي الأول. التطبيق بيتبني بس لما حاجة برا `planner/` تتغيّر، والبلانر
بيتبني بس لما `planner/` يتغيّر. بعد الرفع نفس الخطوة بتعمل Redeploy لـ `atc-planner` في Coolify (`COOLIFY_PLANNER_UUID`)، فبيسحب `:latest` لوحده
(اتأكد من Coolify → `atc-planner` → Deployments).
**من 15-12 Planning تطبيق منفصل (ADR 0110، #818):** مابيقراش حاجة من التطبيق ولا التطبيق بيبعتله حاجة. على السيرفر: `atc-planner`
ليه دومين لوحده `planner.bedaaps.tech` (سجل DNS لنفس الـ VPS) ورا Authelia زي لوحة Coolify وn8n (labels الـ forward-auth نفسها، لأن
Planning من غير مفتاح مالوش تسجيل دخول)، ومن غير `PLANNING_SHARED_KEY` ولا `ATC_APP_URL`؛ و`PLANNER_INTERNAL_URL` و`PLANNING_SHARED_KEY`
بيتشالوا من `atc-app`. بياناته (المكتبة، المكن، الخطة الأسبوعية، اللي اتقطع) بتاعته هو وبتدخل بالإكسيل. **مرة واحدة قبل أول بناء:** الـ package اتعمل
من ريبو Planning-، فلازم GitHub → Packages → `atc-planner` → Package settings → Manage Actions access → Add repository →
`Production-Control` بصلاحية Write؛ من غيرها خطوة الرفع بتفشل بـ 403 والسيرفر بيفضل على الصورة الحالية.

من الـ merge لحد ما النسخة تبقى شغالة: حوالي 5-8 دقايق، من غير أي ضغطة. تتابعه من GitHub → Actions → Deploy (أخضر = السيرفر شغال على الـ commit ده)، وCoolify → `atc-app` → Deployments.
**قبل ميرج فيه migration:** النسخة الاحتياطية اليدوية (تحت) تتاخد **قبل** الميرج على `master`، لأن النشر بقى بيبدأ لوحده.

**الصورة Public** (زي الريبو)، فالسيرفر بيسحبها من غير تسجيل دخول. علشان كده `.dockerignore` بيشيل منها كل اللي مش لازم للتشغيل:
بيانات المصنع (`data/tracking/sheet-final-*.json.gz`، ملفات الخطط)، `tests/` وfixtures بتاعتها، `docs/`، ملفات `.md`، و`planner/`
(ليه صورة لوحده). الأحسن برضه تخلي الـ package Private (تحت). لو الريبو أو الـ package رجعوا Private، الديبلوي
هيفشل في سحب الصورة والنسخة الحالية هتفضل شغالة. وقتها لازم `docker login ghcr.io` على السيرفر بتوكن صلاحيته
`read:packages`، من Coolify → Servers → localhost → Terminal.

- **إعادة نشر أو رجوع لنسخة أقدم:** GitHub → Actions → Deploy → Run workflow، واختار الفرع أو التاج (بيبني ويعمل Redeploy لوحده). أو من Coolify:
  Deployments → Rollback لصورة موجودة على السيرفر.
- تغييرات ملفات `.md` لوحدها مش بتعمل ديبلوي.
- **الـ logs:** Coolify → `atc-app` → Logs.
- الـ CI على GitHub (lint وtypes وtests، `.github/workflows/ci.yml`) بيراجع الـ PRs اللي على `master` مرة واحدة لما تتفتح (مش مع كل push عليها، ADR 0091)، وأول job في `deploy.yml` بيناديه قبل البناء (ADR 0051): لو PR عدّى نفس الشجرة بالظبط (ميرج النشر) مش بيعيد الاختبارات (~20 ثانية)، غير كده بيشغّلها (~5 دقايق)، وفي الحالتين مفيش بناء قبل ما تبقى خضرا. مفيش حاجة بتشتغل لـ `dev`: قبل أي merge على `dev` شغّل بنفسك الفحص الخفيف اللي في `CLAUDE.md` (How work is done): `npx tsc --noEmit` واللينت والبناء واختبارات الجزء اللي اتعدل بس.
- **قفل الأرقام (H5):** بعد أي ديبلوي بيلمس محرك الأرقام، من جلسة ATC Server: صدّر مدخلات التتبع (read-only) كـ
  `{meta, rows}`:
  `psql -At -c "select json_build_object('meta',(select json_build_object('rd',rd,'shift',shift,'mtrError',\"mtrError\") from \"TrackMeta\" where id=1),'rows',(select json_agg(json_build_object('tab',tab,'rowNo',\"rowNo\",'cells',cells,'origin',origin,'voidedAt',\"voidedAt\") order by tab,\"rowNo\") from \"TrackRow\"))" | gzip > in.json.gz`
  ومن ADR 0083 (#629) الإعدادات (اللي كانت تاب Lists) جداول لوحدها: ضيف صفوفها في نفس الملف تحت `settingsRows` (الأداة بتقراها بـ `settingsOfTables` زي التطبيق بالظبط):
  `psql -At -c "select json_build_object('offDays',(select \"offDays\" from \"Settings\" where id=1),'depts',(select coalesce(json_agg(json_build_object('name',name,'area',area,'sortOrder',\"sortOrder\") order by \"sortOrder\",id),'[]') from \"PlantDept\"),'papers',(select coalesce(json_agg(json_build_object('dept',d.name,'line',p.line,'dayPaper',p.\"dayPaper\",'nightPaper',p.\"nightPaper\",'sortOrder',p.\"sortOrder\") order by p.\"sortOrder\",p.id),'[]') from \"PlantDeptPaper\" p join \"PlantDept\" d on d.id=p.\"deptId\"),'machines',(select coalesce(json_agg(json_build_object('name',name,'sortOrder',\"sortOrder\") order by \"sortOrder\",id),'[]') from \"PaperMachine\"),'targets',(select coalesce(json_agg(json_build_object('line',line,'perDay',\"perDay\",'sortOrder',\"sortOrder\") order by \"sortOrder\",line),'[]') from \"LineTarget\"),'components',(select coalesce(json_agg(json_build_object('line',line,'name',name,'perUnit',\"perUnit\",'sortOrder',\"sortOrder\") order by \"sortOrder\",id),'[]') from \"LibComponent\"),'mtrItems',(select coalesce(json_agg(json_build_object('item',item,'component',component,'sortOrder',\"sortOrder\") order by \"sortOrder\",id),'[]') from \"LibMtrItem\"),'routes',(select coalesce(json_agg(json_build_object('bom',bom,'component',component,'mo',mo,'decided',decided) order by id),'[]') from \"LibBomRoute\"))" > settings.json`
  وبعدين `node -e "const z=require('zlib'),f=require('fs');const d=JSON.parse(z.gunzipSync(f.readFileSync('in.json.gz')));d.settingsRows=JSON.parse(f.readFileSync('settings.json'));f.writeFileSync('in.json.gz',z.gzipSync(JSON.stringify(d)))"`.
  (قبل ديبلوي #629 نفسه الجداول لسه مش موجودة: صدّر من غير `settingsRows`، والأداة بتقرا صفوف `lists` القديمة. وبعده صدّر **بـ** `settingsRows`: كده الفحص بيقارن اللي اتنسخ في الجداول باللي كان في التاب.)
  (كل الصفوف مع `origin` و`voidedAt`: الأداة بتعدّ زي التطبيق بالظبط، `fromRows`: صفوف `sheet-gone` = صفوف MTR اتشالت من شيت الـ MTR، محفوظة بس مش بتتعدّ، D224؛ والصف الملغي بيتقري فاضي، D223)
  وبعدين **قبل** الديبلوي: `docker cp in.json.gz <atc-app>:/tmp/in.json.gz && docker exec <atc-app> node scripts/dist/tracking-number-lock.mjs /tmp/in.json.gz --write /tmp/before.json`،
  و**بعده** على الكونتينر الجديد بنفس الملفين (`docker cp` للـ `before.json` كمان): `... --check /tmp/before.json`.
  ديبلوي REFACTOR لازم يطلع `number lock: identical`، أي فرق = الديبلوي يرجع (Rollback). ديبلوي فيه RULE بيطلع فروق بس في اللي الـ ADR بتاعه بيقوله.
  المحرك المرجعي القديم (B17) اتشال بعد فحص H5 (#206، 12-12: متطابق على مدخلات المصنع). تصدير 10-12 قبل H5: `/srv/atc-ops/exports/track-inputs-live-20261210T0441Z.json.gz`.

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

## ساعة التطبيق (مرة واحدة، من صاحب الأبلكيشن)
التطبيق مبقاش بينادي أي موديل (ADR 0077، #593): `ANTHROPIC_API_KEY` اتشال، امسحه من Coolify بعد النشر.

### ساعة التطبيق
على السيرفر الساعة شغالة جوّه الكونتينر نفسه: `scripts/server-clock.mjs` بينادي `/api/automations/tick` مرة كل ساعة (الدقيقة 7)،
والتطبيق بيمسح اللي خلصت مدته: الجلسات المنتهية، رسايل الـ Inbox القديمة، وصور الـ API القديمة.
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
