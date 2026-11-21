# الخطة الأسبوعية من الإيميل عن طريق n8n

n8n شغّال على سيرفر المصنع (Coolify → مشروع ATC → خدمة `n8n`) على `https://n8n.bedaaps.tech`.
بيتابع صندوق بريد التخطيط على Outlook/365، وأي إيميل فيه ملف Excel بيبعته للأبلكيشن.
الأبلكيشن بيقرا رقم الخطة وأسبوعها، وبيحط **كارت استيراد** في الـ Inbox بتاع المالك.
**مفيش حاجة بتتسجّل غير لما المالك يوافق.**
تفاصيل المنطق في [docs/features/19-email-plan-import.md](../features/19-email-plan-import.md).

## 1) مفتاح الأبلكيشن (مرة واحدة)
- في Coolify، افتح `atc-app`، وبعدها Environment Variables. هتلاقي `EMAIL_IMPORT_KEY`، وهو سر عشوائي طوله 32 حرف أو أكتر (حروف وأرقام و `-` و `_`).
- من غير المفتاح ده، المسار بيرجّع 503 ومبيعملش أي حاجة.

## 2) ربط Outlook في n8n
n8n بيتكلم مع Outlook بـ OAuth، ومحتاج **App registration** في Microsoft Entra (Azure)، ودي غالبًا شغل الـ IT:
- Redirect URI:
  ```
  https://n8n.bedaaps.tech/rest/oauth2-credential/callback
  ```
- الصلاحيات المطلوبة (Delegated): `Mail.Read` و `offline_access`.
- في n8n، اعمل Credentials جديدة من نوع **Microsoft Outlook OAuth2 API**، وحط فيها الـ Client ID والـ Client Secret، وبعدين Connect بحساب صندوق التخطيط.

## 3) الـ Workflow
- في n8n اختار **Import from file**، وارفع [n8n-email-plan.json](n8n-email-plan.json).
- في نود **Send to ATC**: Credential من نوع **Header Auth**:
  - Name: `Authorization`
  - Value: `Bearer ` وبعدها قيمة `EMAIL_IMPORT_KEY`.
- اختياري: في نود **Keep the Excel plan**، حط إيميلات المخطِّطين في `SENDERS`، علشان أي إيميل تاني فيه Excel يتجاهل.
- فعّل الـ workflow (Active).

## الإيميل يبقى شكله إزاي
أسهل حاجة إن العنوان يبقى فيه الرقم والتاريخ، مثلًا: `Plan 28 - 22/11/2026`.
لو العنوان مش واضح، Claude بيقرا نص الإيميل. ولو ملقاش الرقم أو التاريخ مكتوبين صريح، المالك بيوصله تنبيه في الـ Inbox علشان يستورد الخطة يدوي.

## ردود المسار
| الكود | المعنى |
|---|---|
| 201 | الكارت اتعمل |
| 200 | نفس الملف ليه كارت مستني بالفعل |
| 401 | المفتاح غلط |
| 422 | الملف مش Excel، أو الرقم أو التاريخ ماتقروش (المالك بيوصله تنبيه) |
| 503 | المفتاح مش متظبط على السيرفر |
