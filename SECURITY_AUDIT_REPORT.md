# LiveStar — تقرير التدقيق الأمني

> هذا التقرير يوثق تدقيق المصدر المحلي. نسخة النشر المنتقاة تحافظ على مخطط الإنتاج وترحيلاته العشرة وتستبعد مصدر AI غير المنشور. أعداد اختبارات نسخة النشر وحدودها موضحة في [سجل الإصدار](docs/SECURITY-DEPLOYMENT-20261201.md)؛ حالة التدقيق المحلي التاريخية أدناه لا تحدد حالة تشغيل Render.

**فترة العمل:** 2026-11-30 إلى 2026-12-01. **الحالة:** إصلاحات محلية، دون نشر أو تعديل بيانات الإنتاج.

## النطاق والمنهج

رُوجع مصدر NestJS وNext.js وFlutter/Kotlin، مخطط PostgreSQL وترحيلاته ودواله وصلاحياته، LiveKit، DU وPK، Docker، CI والتوقيع والنسخ الاحتياطي. المصدر الأساسي هو `livestar/`؛ لم تستبدل نسخ التسليم أو التعديلات السابقة. حُفظت نسخة قبل العمل في `artifacts/security-audit-20261130/before-source.zip` وبيان بصماتها.

استخدمت عائلات ضوابط OWASP Top 10 وAPI Security Top 10 وASVS وMASVS لتوجيه المراجعة اليدوية والاختبارات. هذا **ليس شهادة امتثال أو إثبات أمان كامل**، ولا اختبار اختراق خارجيًا بلا حدود. الاختبارات النشطة استهدفت localhost وخدمات Docker وقاعدة `livestar_security_20261130_test` فقط؛ لم تُنفذ اختبارات تحميل أو حجب خدمة أو هجمات على مستخدمين حقيقيين.

المصدر المحلي يتضمن عمل AI غير منشور وترحيلًا حادي عشر محفوظًا؛ الإنتاج السابق له عشرة ترحيلات. أرقام اختبارات المصدر المحلي لا تعني نشر تلك الوظائف. بقي AI غير الجاهز معطلًا وDU رصيدًا ترويجيًا مجانيًا دون شراء أو سحب نقدي.

## نموذج التهديدات ونقاط الدخول

النموذج الكامل في [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md). الحدود الأساسية: المتصفح/WebView → Next → API → قاعدة محدودة الصلاحيات؛ API/العميل → LiveKit؛ المشغّل → هوية الترحيل؛ المصدر → CI/Docker → جهاز توقيع المالك؛ قاعدة البيانات → نسخة مشفرة → الاستعادة.

جُرد **65 مسار API** وطابقها OpenAPI المحلي. منها 38 تحمل AuthGuard، والباقي قراءة عامة أو تبادل/استعادة بيانات اعتماد؛ وصف «عام» لا يعني خللًا. أعادت المسارات المحمية الـ38 كلها 401 لطلبات بلا جلسة، دون تسريب SQL أو stack. الجرد ليس ادعاء اختبار كل احتمال هجومي لكل مسار. راجع `api-route-inventory.json` و`anonymous-route-probe-result.json` في مجلد الأدلة.

الأصول: كلمات المرور والجلسات والهوية، صلاحيات الإدارة، المحتوى والوسائط، رصيد DU وسجلاته ونتائج PK، أسرار النشر والتوقيع والنسخ. المهاجمون: زائر مجهول، حساب عادي/محظور، إدخال خبيث، ملف تسليم مستبدل، ومراقب عمليات محلي. اختراق حساب مزود أو جهاز توقيع ليس مثبتًا باختبار التطبيق.

## النتائج المؤكدة والإصلاحات

لم تُثبت ثغرة Critical أو High قابلة للاستغلال ضمن الاختبارات المنفذة. هذا لا ينفي وجودها خارج التغطية. درجات CVSS التالية تقديرات سياقية 3.1، وليست نتيجة ماسح أو شهادة؛ لا توضع درجة رقمية عندما لا يتضح نموذج الاستغلال.

| ID | الخطورة | النتيجة وموقعها | الأثر والإصلاح ودليل إعادة الاختبار |
| --- | --- | --- | --- |
| SEC-01 | Medium، 4.3 | `apps/api/src/streams/streams.service.ts`، sendMessage | لم يتحقق إرسال الدردشة من الحظر بين الطرفين. أضيف فحص الاتجاهين؛ HTTP حقيقي يعيد403 بلا صف رسالة، وتبقى الدردشة المسموحة201. CWE-862؛ `AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:L/A:N`. |
| SEC-02 | Medium، 5.3 | خدمات streams وdu وbattles، مسارات القراءة العامة | بقيت بيانات ودردشة ونشاط البث TERMINATED ظاهرة رغم سياسة الإخفاء الإداري. حُجبت القراءات والـSQL joins بما يشمل المعركة من جهة الخصم؛ خمس قراءات404 ولقطة الخصم battle:null، مع بقاء ENDED والسجلات والأرصدة. CWE-200؛ `AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N`. |
| SEC-03 | Medium، 4.3 | `apps/web/next.config.ts` | صفحات الويب تقبل إطارًا من موقع آخر. ثبت عرض الدخول في إطار محلي قبل الإصلاح، ثم رفضه Chromium فعليًا. أضيف CSP frame-ancestors/object-src/form-action، وXFO DENY وnosniff وno-referrer وPermissions-Policy مع حفظ الكاميرا والميكروفون. لم يثبت استيلاء على حساب. CWE-1021؛ `AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N`. |
| SEC-04 | Low | `apps/api/src/social/social.service.ts`، report | أعاد استخدام فحص الحظر منع الضحية المحظورة من الإبلاغ. فصلت أهلية التقرير عن التفاعل؛ report200 وإدخال SQL، مع استمرار منع المتابعة والدردشة403. |
| SEC-05 | Medium، أثر مشروط | `.dockerignore` و`infra/docker/api.Dockerfile` | سياق البناء والنسخ الواسع يقبلان ملفات اعتماد محلية متداخلة. دخلت أربع ملفات اصطناعية صورة scratch قبل الإصلاح؛ يمنعها اختبار Docker الفعلي بعده. استُخدمت قائمة مصادر مسموحة واستثناءات مفاتيح/بيئة/أرشيفات. لم يثبت تسريب سر حقيقي أو نشر صورة حساسة. CWE-200/538. |
| SEC-06 | Medium، 5.0 سياقيًا | `infra/postgres/10-app-role.sh` | كلمة مرور دور التطبيق كانت في argv لأداة psql. نُقلت إلى getenv داخل psql، مع -X ومنع prompt وحفظ quoting. أثبت تسجيل اصطناعي خلو argv/stdin من القيمة؛ نجح إنشاء الدور وإعادة التنفيذ على cluster PG17 مستقل. CWE-214؛ `AV:L/AC:L/PR:L/UI:R/S:U/C:H/I:N/A:N`. |
| SEC-07 | Low | `scripts/sign-android-release.py` | Python -O يعطل assert المستخدمة للتحقق من حزمة التوقيع. قبل الإصلاح قُبل hash خاطئ في fixture؛ استُبدلت assert بفشل صريح، وقُيدت المسارات والروابط والامتدادات. يرفض الاختبار المحسّن الملف المتلاعب به؛ لم تُستخدم مفاتيح حقيقية. |
| SEC-08 | Low، دفاع إضافي | `LiveStarBrowserView.kt` و`MediaRequestPolicy.java` | غاب شرط foreground/سلامة المستند عن طلبات ونتائج صلاحية الوسائط المتأخرة. أضيف حارس دورة حياة وتنقل وفشل مستند؛ نجحت9 حالات JVM. لا يُدّعى إثبات تجاوز Android أو التقاط خلفي على هاتف؛ لم يُبنَ APK. |
| SEC-09 | Medium تشغيلي | `infra/backup/restore.sh` | لم يمرر السكربت dbname إلى pg_restore؛ فشلت استعادة فعلية برسالة تطلب -d أو -f. أضيف --dbname="$PGDATABASE". نجحت17 حالة استعادة مشفرة ومطابقة42 جدولًا و11 ترحيلًا وصلاحيات الدور، مع رفض تلف الملف والمفتاح الخاطئ والوجهة غير الفارغة. لا تمثل استعادة إنتاج. |

تفاصيل المصدر والأدلة لكل مجال: `auth-review.md`، `api-live-review.md`، `du-db-review.md`، `web-review.md`، `mobile-review.md` و`infra-review.md` داخل `artifacts/security-audit-20261130/`. حالة الاستعادة النهائية أعلاه تحدث فقرة عدم اختبارها في المراجعة المرحلية للبنية.

## تقويات إضافية ومخاطر مشروطة

- **Low / سلسلة التوريد:** ثُبتت checkout/setup-node إلى SHA موثقة، وعُطل الاحتفاظ باعتماد checkout. لم يثبت اختراق action. تحتاج الملفات المعدّلة تشغيل CI بعد موافقة النشر؛ الفحوص المحلية ليست تشغيل GitHub Actions.
- **Low / جذر ثقة التوقيع:** hash أداة apksigner في ملف ملاصق لها ليس مصدر ثقة مستقلًا. أصبح `--apksigner-sha256` مطلوبًا ويجب أخذه من SDK موثوق مستقل. يرفض الاختبار استبدال JAR وprovenance معًا؛ لم يثبت اختراق أداة فعلية.
- **Low / سلامة الاختبارات:** كانت fixtures تقبل وجهة بعيدة إذا احتوى اسم القاعدة test أو فُعّل override. حارس مشترك يفرض loopback واسم اختبار ويرفض معاملات اتصال تتجاوز المضيف. نجحت4 حالات، دون تعديل DDL.
- **Medium مشروط بعد اختراق عملية، أُصلح محليًا:** حذف متغير مالك القاعدة من JavaScript لا يمحو نسخة البيئة الابتدائية في `/proc`. أضيف execve يستبدل مشغّل الإعداد ببيئة منقاة قبل تشغيل الخادمين، ويرفض طور التشغيل إذا استقبل مفتاح المالك. نجحت11 حالة تشمل استبدالًا فعليًا وثباتPID واختفاء العلامة من `/proc` وإشارات الإنهاء والفشل المغلق. لم يوجد RCE مثبت ولم تُقرأ بيئة حقيقية. يلزم Linux وNode22.15+ أو24 مع direct-node CMD الحالي؛ أب npm/shell طويل العمر يحمل السر يبقى خارج هذا الحد. اختُبر Node24 وخدمات اصطناعية، لا صورة Docker أو تشغيل الإنتاج الكامل. لا يمثل ذلك عزلًا تامًا بين عمليات UID واحدة. الدليل `startup-fix-result.json`.

## تغطية مراجعة الحسابات وAPI والبث والبيانات

| المجال | ما تحقق وما لم يثبت |
| --- | --- |
| كلمات المرور والجلسات | scrypt مملح ومحدود التزامن؛ JWT بخوارزمية وissuer/audience/expiry؛ ربط sub/sid بجلسة وحساب وصلاحيات حالية.18 حالة JWT حقيقية، وتدوير refresh وكشف replay عبر DB، وإبطال بعد reset/deletion وlogout للويب والموبايل. لا ادعاء منع استخدام رمز مسروق قبل اكتشافه أو إبطاله. |
| CSRF/CORS/المعدّل | Origin مطابق للويب وrefresh، cookie HttpOnly/Strict/Secure في الإنتاج، نقل mobile مستقل.3 اختبارات HTTP تثبت quota10 للدخول و5 للتسجيل وعدم تجاوزها بـX-Forwarded-For، وCORS مطابق. الحدود في الذاكرة/حسب المسار والعنوان لا تكفي وحدها للتخمين الموزع. |
| SQLi/BOLA/mass assignment | استعلامات مقيّدة وDTO whitelist وactor من الخادم، ورفض تعديل الدور/السعر/المرسل. اختبارات RBAC وملكية وجلسات و38 رفضًا مجهولًا؛ لا حقن SQL ناجح أو تجاوز صلاحيات مثبت. |
| XSS/open redirect/رفع الصور | React text وJSON-LD مع escaping، allowlist لصورة محدودة، وreturnTo محلي. اختُبرت حمولة markup وثلاث وجهات تحويل في Chromium؛ لا تنفيذ. لا يوجد مسار رفع ملف عام يقبل PHP/ملفات تنفيذية؛ لا يُدّعى فحص كل decoder على هاتف. |
| RCE/SSRF/command injection/traversal/deserialization/prototype pollution | مراجعة sinks وواجهات URL والأوامر والمسارات والتحقق. لم يثبت مدخل مستخدم يصل إلى تنفيذ أمر أو fetch تعسفي. موضع Semgrep الوحيد JSON-LD آمن في السياق المراجع. إصلاح traversal في أداة التوقيع محلي؛ لا يعني فحص كل تبعية أو إثبات غياب كل فئة. |
| LiveKit/WebSocket | المنح مقيدة بالغرفة والهوية والناشر، JWT المضيف900ث والمشاهد600ث. نُشر ميكروفون محلي وحُذفت الغرفة؛ رُفض رمزا المضيف والمشاهد القديمان دون إعادة إنشائها مع auto_create:false. لا Nest WebSocket chat gateway مستقل؛ الدردشة REST. لم تختبر إعدادات LiveKit Cloud أو تعطل شبكة هاتف. |
| DU/PK | أقفال ومعاملات ومفاتيح idempotency، حساب صحيح دون float، منع السالب والتكرار وتزوير نقاط PK، وسجلات محمية. نجحت اختبارات PostgreSQL الفعلية؛ لا مدفوعات نقدية. هدايا وإعجابات حسابات متعددة ومزارع الحسابات تبقى خطر إساءة استخدام. |
| PostgreSQL | دور livestar_app في Neon لا superuser/createRole/createDB/bypassRLS ولا CREATE schema/إدخال أدوار/UPDATE DU أو audit. الاستعلامات الإنتاجية catalog فقط. لا RLS لعزل كل مستخدم؛ الخادم مسؤول عن actor. لم تُختبر كل أسرار الاتصال الفعلية أو قيود الشبكة من خارج المزود. |
| Android | TLS errors تُلغى، origins/navigation مقيدة، لا JS bridge عام، manifest/release/backup/cleartext وسياسة الوسائط راجعت.9 حالات Java و14 فحص مصدر؛ لا Flutter/Gradle build أو هاتف أو تحليل APK جديد. |

## الأدوات والنتائج الفعلية

| الأداة / الفحص | النتيجة |
| --- | --- |
| npm audit الكامل | صفر نتائج وقت الفحص، بما يشمل dev؛ لا ضمان للمستقبل |
| OSV querybatch API |452 زوج حزمة/إصدار من lock، دون نتائج معروفة؛ لم يُشغّل برنامج OSV Scanner المحلي |
| Gitleaks8.30.1 | مصدر العمل وتاريخ Git القابل للوصول16 commit؛ ست نتائج لكل نطاق تخص ثوابت JWT في اختبارات، دون سر إنتاج مؤكد. القيم محجوبة؛ التاريخ المحذوف/غير القابل للوصول والنسخ الخاصة خارج النطاق |
| Semgrep-core1.101.0 |13 قاعدة sinks مخصصة على104 ملفات TS/JS، دون أخطاء parse؛ مرشح JSON-LD واحد روجع ولم يثبت XSS. نسخة محرك أصغر مثبتة بسبب المساحة، وليست أحدث إصدار أو حزمة OWASP شاملة |
| API / الحساب الدقيق |297 حالة API ناجحة بتشغيل maxWorkers=1، و17 للحساب الدقيق |
| PostgreSQL / اتساق المخطط |101 ناجحة تشمل4 حارس الوجهة؛9 فحوص مخطط ثابتة |
| وحدات الويب / Prisma config |31 و4 ناجحة؛ تشمل وحدات AI محلية لا تمثل جاهزية نموذج |
| اختبارات البنية والتوقيع |14 ناجحة، تشمل Docker scratch فعليًا؛ ليست إعادة بناء صورة API الكاملة |
| المتصفح |5 حالات أمنية على Next المبني فعليًا: headers ومنع frame وhydration وXSS وreturnTo |
| HTTP الحقيقي |23 تحققًا بعد الإصلاح، و38 رفضًا للمسارات المحمية، ودورة مصادقة حقيقية1؛ البيانات محلية ونُظفت حسابات التجهيز عبر دورة الحذف |
| النسخ والاستعادة |17 تحققًا؛42 جدولًا و1051 صف تجهيز محلي و11 ترحيلًا؛ مفتاح/ملفات الاختبار المؤقتة حُذفت |
| Android |9 JVM ناجحة؛ لا بناء أو اختبار جهاز فعلي |
| مشغّل الإنتاج |11 حالة فعلية لـexecve/الإشارات مع خدمات اصطناعية، على Linux/Node24 فقط |
| البناء والأنواع |بناء NestJS وNext.js وفحص TypeScript ناجح |

تعذر استخدام ZAP وTrivy وCodeQL المحليين: غير مثبتة، ومساحة الجهاز لا تسمح بتنزيل صور/أدوات كبيرة؛ **لم تُنفّذ ولم تُنسب إليها نتائج**. لم يُنفذ fuzzing واسع أو فحص CVE كامل لصورة النظام أو اختبار تطبيق على هاتف. سجل المحاولات محفوظ؛ تشغيل متوازٍ لاختبار scrypt تجاوز المهلة وأثر على الحالة التالية، ثم نجحت المجموعة كاملة بتزامن محدود، دون إضعاف hashing. صُحح افتراض عنوان Docker في أداة اختبار النسخ؛ الخطأ الحقيقي في pg_restore عولج في المصدر واختُبر مجددًا.

## الاستضافة والمخاطر المتبقية

- قراءات Render/GitHub/Neon بتاريخ2026-11-30 فقط؛ بقي Render Free بخدمة واحدة ولم تضاف موارد أو خدمات مدفوعة. لم يُرسل commit أو يتغير الإنتاج.
- Neon: نافذة history المعلنة21600ث (6ساعات)، وفرع production غير محمي، والاتصال العام غير محجوب. ليست هذه وحدها إثبات وصول غير مصرح؛ تحتاج قرار تعافٍ وحماية فروع ملائمين، دون افتراض توفر خيارات مدفوعة.
- أعاد GitHub rulesets قائمة فارغة؛ قراءة classic branch protection رُفضت403 لصلاحية التكامل، لذلك الحماية الكلاسيكية **غير متحقق منها**. لم تُفحص MFA لحسابات المزودين أو صلاحيات كل متعاون.
- طلب HEAD عام محدود لم يتلق استجابة من مسار العميل؛ لم تُعطل TLS، ولا يُعد ssl_verify_result=0 دون استجابة إثبات شهادة ناجحة. تحقق HTTPS السابق للنشر ليس اختبارًا جديدًا في هذا التدقيق.
- لا دليل على جدول نسخ إنتاجي تلقائي أو تخزين خارجي ثابت أو تحقيق RPO/RTO. جولة الاستعادة المحلية تثبت الأدوات والحفاظ على البيانات، لا استعادة إنتاج أو مقاومة اختراق مضيف النسخ.
- MFA للإدارة، مقاومة التخمين والحسابات الموزعة، مراجعة الاعتماديات Flutter بقفل حقيقي، تثبيت وتحديث digest صور النظام وفحصها، واختبارات هاتف وشبكات وحمل تبقى مطلوبة. لا يُضاف lock مصطنع دون SDK.
- ليست هناك غرف خاصة أو واجهة شخصية مكتملة لإنشاء block/mute؛ لا يمكن اعتماد صلاحيات منتج غير موجود. لا يساوي حجب مسار API ضمان سلوك Cloud غير المختبر.
- البريد معطل في إعداد الإنتاج السابق؛ استعادة كلمة المرور عبر البريد لا تصبح متاحة بمجرد نجاح Mailpit محليًا. يلزم أيضًا إكمال سياسة الاحتفاظ والدعم والاستجابة للحوادث.

## إعادة الاختبار والجاهزية

الأوامر الأساسية: `npm run build` و`npm run typecheck`، و`npm run test --workspace @livestar/api -- --maxWorkers=1`، و`npm run test:web:unit` و`npm run test:prisma:config`، و`npm run db:check-static`، و`python3 -m unittest discover -s scripts -p 'test_infra_security.py' -v`، و`node --test scripts/start-free.test.mjs`، و`node apps/mobile/test/run-native-security-tests.mjs`.

اختبارات DB وHTTP والنسخ تحتاج قاعدة loopback اختبارية ومفاتيح محلية وخدمات معزولة؛ لا تستخدم URL إنتاج أو تشغيل fixtures على قاعدة المستخدمين. سكربتات الأدلة وحراسها محفوظة في مجلد التدقيق. جميع نتائج البناء والتشغيل المحلي والنشر والهاتف حالات مستقلة.

**التقييم:** الإصلاحات المثبتة محليًا تحسن الأمان، لكن هذا التدقيق لا يعتمد المنصة اعتمادًا تجاريًا أمنيًا شاملًا. الإنتاج لم يتلق الإصلاحات بعد؛ يلزم موافقة منفصلة على نسخة نشر منتقاة، ثم فحصها بعد النشر، وإغلاق أو قبول المخاطر المتبقية بأدلة. لا ادعاء أمان100%.

قائمة الملفات المعدلة والمضافة وبصماتها محفوظة في `artifacts/security-audit-20261130/changed-files.json`. مخطط Prisma وseed والترحيلات القائمة لم تتغير، ولا حُذفت ملفات المصدر السابقة. تقرير حد العملية النهائي وملخص التسليم في مجلد الأدلة يحدّثان حالة اختبارات startup.

## الملفات المعدلة والمضافة فعليًا

- `.dockerignore` — معدل
- `.github/workflows/android.yml` — معدل
- `.github/workflows/ci.yml` — معدل
- `apps/api/src/battles/battles.service.ts` — معدل
- `apps/api/src/du/du.service.ts` — معدل
- `apps/api/src/social/social.service.ts` — معدل
- `apps/api/src/streams/streams.service.ts` — معدل
- `apps/api/test/battles.spec.ts` — معدل
- `apps/api/test/du.spec.ts` — معدل
- `apps/api/test/phone-ai-host.spec.ts` — معدل
- `apps/api/test/social.e2e.spec.ts` — معدل
- `apps/api/test/streams.spec.ts` — معدل
- `apps/mobile/README.md` — معدل
- `apps/mobile/android/app/src/main/kotlin/com/livestar/live/LiveStarBrowserView.kt` — معدل
- `apps/web/next.config.ts` — معدل
- `docs/FREE-DEPLOY.md` — معدل
- `infra/README.md` — معدل
- `infra/backup/restore.sh` — معدل
- `infra/docker/api.Dockerfile` — معدل
- `infra/postgres/10-app-role.sh` — معدل
- `packages/database/README.md` — معدل
- `packages/database/test/admin.test.ts` — معدل
- `packages/database/test/auth.test.ts` — معدل
- `packages/database/test/du.test.ts` — معدل
- `packages/database/test/ledger.test.ts` — معدل
- `packages/database/test/phone-ai-host.test.ts` — معدل
- `packages/database/test/pk.test.ts` — معدل
- `packages/database/test/profile-avatar.test.ts` — معدل
- `scripts/sign-android-release.py` — معدل
- `scripts/start-free.mjs` — معدل
- `scripts/start-free.test.mjs` — معدل
- `SECURITY_AUDIT_REPORT.md` — مضاف
- `apps/api/test/auth-security.spec.ts` — مضاف
- `apps/api/test/rate-limit-security.e2e.spec.ts` — مضاف
- `apps/api/test/streams-security.spec.ts` — مضاف
- `apps/mobile/android/app/src/main/java/com/livestar/live/MediaRequestPolicy.java` — مضاف
- `apps/mobile/test/native/MediaRequestPolicySecurityTest.java` — مضاف
- `apps/mobile/test/run-native-security-tests.mjs` — مضاف
- `apps/web/test/security-headers.browser.mjs` — مضاف
- `apps/web/test/security-inputs.test.ts` — مضاف
- `docs/THREAT_MODEL.md` — مضاف
- `packages/database/test/local-test-database.test.ts` — مضاف
- `packages/database/test/local-test-database.ts` — مضاف
- `scripts/test_infra_security.py` — مضاف
