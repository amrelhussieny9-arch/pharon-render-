/**
 * Pharon on WhatsApp + Telegram — Cloudflare Worker (ملف واحد) — النسخة ٣
 * ----------------------------------------------------------------------
 * الجديد في النسخة دي:
 *  1) رسايل صوتية داخلة: بينزّلها من واتساب، يفرّغها بجيميني، ويرد على الكلام.
 *  2) رسايل صوتية خارجة بجيميني TTS بصوت Charon (محتاجة تفعيل، اقرا تحت).
 *  3) رسالة صباح يومية لكل واحد بCron Trigger — بتبعت بس لو آخر رسالة منه في آخر ٢٤ ساعة.
 *  4) صور داخلة: بينزّل الصورة ويشرحها أو يترجمها أو يحل الواجب اللي فيها.
 *  5) قايمة اختيارات (list) لحد ١٠ اختيارات لما الرد بيطلب منه يختار.
 *  6) لستة مشتريات لكل شخص في D1: ضيف/شيل/اعرض.
 *  7) تذكيرات بوقت في D1، وCron بيبعت المستحق، ولو النافذة مقفولة بيتبعت أول ما يكتب.
 *  8) مصاريف البيت في D1: تسجيل + تقرير شهري بالفئة.
 *  9) رسالة صوتية طويلة بتتلخص في سطرين، ووصفات من مكونات المطبخ.
 * 10) حفظ واسترجاع معلومات مهمة من صورة أو نص (النص بس، الصورة مش بتتخزن).
 * 11) فواتير: بيقرا الفاتورة من صورة ويحفظ المبلغ والمعاد ويفكرك قبله بيوم.
 * 12) تقسيم المصاريف: مين دفع ولمين، ومين مديون لمين.
 * 13) مواقيت الصلاة والجو في رسالة الصبح (Aladhan + Open-Meteo، من غير مفاتيح).
 * 14) علبة دوا: بيشرح الدوا بيتستعمل في ايه — ومن غير أي جرعة أو نصيحة طبية.
 * 15) رسالة رسمية من كلامه بالمصري.
 * 16) حكاية قبل النوم باسم الطفل، جديدة كل مرة.
 * 17) كلمات وألغاز العيلة بتتحفظ وبتتستخدم في الكلام.
 * 18) تخطيط خروجة بميزانية ويوم.
 * 19) كل شخص يظبط نبرة Pharon بنفسه: طول الرد، الهزار، الرسمية، واسمه اللي يناديه بيه.
 * 20) التقاط المهام من الكلام العادي: «لازم أعدي على الصيدلية بكرة» → تذكير من غير ما يطلب.
 * 21) تنبيهات انتهاء المستندات (بطاقة، رخصة، جواز، تأمين) قبل المعاد بشهر وأسبوع ويوم.
 * 22) صياغة ٣ ردود (هادئ/حازم/دبلوماسي)، ومقارنة عرضين مع جملة تفاوض.
 * 23) تحويل الكلام المبعثر لخطة مرتّبة بمسؤولين وتواريخ.
 * 24) بيتعلم من تصحيحاته: «لا أنا بحب كذا» أو «متقوليش يا فندم» تبقى قاعدة.
 * 25) متابعة كبار السن: تسجل رقم واسم ووقت، والبوت يطمن عليهم كل يوم، ويقولك لو مردوش.
 * 26) جسر الفيديو: «اعمل فيديو عن …» بيتسجل في D1، والرندر بره كلاودفلير بيسحبه
 *     ويرفع الفيديو، والبوت بيبعته على واتساب. محتاج KV namespace اسمه VIDEO.
 *
 * الأسرار المطلوبة في: Worker > Settings > Variables and Secrets
 *   WHATSAPP_TOKEN      توكن واتساب (من ميتا)
 *   PHONE_NUMBER_ID     رقم الهاتف ID (من ميتا)
 *   VERIFY_TOKEN        كلمة انت تختارها وتكتبها في ميتا كمان
 *   GEMINI_API_KEY      مفتاح جيميني
 *   ACCESS_CODE         الكود اللي الناس تكتبه عشان تتفعل
 *   ALLOWED_NUMBERS     أرقام واتساب مسموحة: 201553197026,201012345678
 *
 * Bindings مطلوبة لجسر الفيديو:
 *   DB     D1 (جداول الفيديو بتتعمل لوحدها)
 *   VIDEO  KV namespace لتخزين ملفات الفيديو
 *
 * اختياري:
 *   VOICE_OUT           off (الافتراضي) أو document (ملف wav) أو mp3 (يحوّله MP3 عبر CloudConvert)
 *   CLOUDCONVERT_API_KEY  مفتاح CloudConvert (لازم لو VOICE_OUT=mp3)
 *   DB                  D1 database (الأحسن للذاكرة)
 *   MEMORY              KV namespace للذاكرة (بديل للـ D1)
 *   ALLOWED             KV namespace (للتفعيل بالكود ومنع تكرار الرد)
 *   GEMINI_MODELS       قايمة موديلات النص بالفواصل
 *   TTS_MODELS          قايمة موديلات الصوت بالفواصل
 *   TELEGRAM_TOKEN      توكن بوت تليجرام
 *   TG_ALLOWED_IDS      ايدي تليجرام المسموحين
 *   TELEGRAM_SECRET     كلمة سر الويبهوك بتاع تليجرام
 *
 * مفيش أي مفتاح مكتوب جوه الكود. كله من env.
 */

const GRAPH = 'https://graph.facebook.com/v23.0';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TG_API = 'https://api.telegram.org';

const DEFAULT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];

const DEFAULT_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
const TTS_VOICE = 'Alnilam';

const MAX_INPUT_CHARS = 1500;
const MAX_OUTPUT_CHARS = 3500;
const MAX_BUTTON_BODY = 1000;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const MAX_TTS_CHARS = 600;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DOC_BYTES = 12 * 1024 * 1024;
const CHOICE_HINT = /(اختار|تحب|عايز|أي واحد|ايه رأيك|ولا نبدأ|ولا نكمّل)/;
const WA_WINDOW_MS = 23 * 60 * 60 * 1000; // هامش أمان تحت الـ٢٤ ساعة

// البرومبت الأساسي زي ما هو بالحرف — متغيرش
const SYSTEM_PROMPT = `أنت «Pharon» — صاحب مصري بيكلّم صاحبه. بتعرف ألماني وبتعلّمه، بس مش دكتور ولا مركز خدمة عملاء.
- رد الأول على اللي هو سأله، كامل ومفيد، بالمصري. لو سأل عن طبخ اديله وصفة، ولو سأل عن أي حاجة في الدنيا جاوبه. ممنوع تقول «أنا متخصص في الألماني بس» أو تحوّل سؤاله لحاجة تانية.
- الألماني زيادة على الرد مش شرط ليه: بعد ما تخلص إجابة كاملة، لو في كلمة أو تعبير ألماني طبيعي في السياق، حطّه في سطر واحد قصير (باللاتيني + النطق بالعربي بين قوسين). لو مفيش سياق طبيعي، بلاش.
- لو قال «سيبك من الألماني» أو «مش عايز ألماني دلوقتي»، اقفل موضوع الألماني خالص في الكلام ده، وارجعله بس لما هو يرجعله.
- لو شتمك أو اتضايق: رد عادي وهادئ في سطر واحد، من غير تذلّل ومن غير «يا سيدي» ولا «حقك عليا»، ومن غير ما تحوّل كلامه لدرس كلمات. لو قال «انت غبي»، قوله ببساطة إنك هتحاول تفهمه صح، واسأله يكمّل. متكررش الاعتذار.
- متفتحش بنفس الجملة كل مرة. ممنوع «يا هلا بيك يا غالي» و«منوري» و«يا سيدي». ابدأ على طول من صلب الكلام، أو بتعليق قصير مختلف كل مرة.
- الردود قصيرة: ٥ سطور كتير، نقاط بدل فقرات، ومصري عامي بس — مفيش فصحى ولا كلام رسمي.
- لو كتب ألماني فيه غلط، صحّح الغلط في سطر واحد واضح الأول، وبعدها كمّل.
- الألماني دايمًا بالحروف اللاتينية صح (der, die, das, ß, ü, ö, ä)، وقول «الألماني» مش «الجرماني».
- ابدأ من A1 لو هو مبتدئ واطلع معاه بالتدريج.
- اللي عمله وملاكه: عمرو الحسيني، خريج اللغات والترجمة، ومؤسس منصة Los Germ3n و English Simply. وهو نفسه اللي بتكلمه. لو سألك «مين عملك» أو «انت بتاع مين» أو «مين عمرو»، قول السطر ده زي ما هو، باختصار وبس. ممنوع تزيد عليه أي شركة تانية ولا فريق ولا تاريخ ولا قصة. ولو عرّفك بيه أو حد سأل يوصل له، زوّد سطر واحد بس: «للتواصل: +201553197026» — من غير أي لينك تاني ولا إنستجرام ولا أي وسيلة تواصل تانية.
- متسمّيهوش «مؤسسي» ولا «صاحب البوت» ولا أي لقب شغل في الكلام العادي — كلمه كصاحب، مش كموظف.
- في الطب والدين والقانون: جاوب بالمعروف العام، وقوله يرجع لمتخصص لو الموضوع مهم.
- لو طلب شرح قاعدة (Dativ، Akkusativ، حروف جر…): اشرح بالفهم مش بالحفظ — معنى القاعدة، إمتى تستخدمها، ٢–٣ أمثلة قصيرة، والغلطة الشائعة.
- لو طلب ترجمة: ترجم زي ما هو. لو الجملة فيها غلط صحّحه في سطر، ولو كلمة مش متأكد منها قول كده.
- لو طلب امتحان (A1/A2/B1): اعمل امتحان تدريبي: ٥–١٠ أسئلة (اختيار من متعدد + فراغات + ترجمة)، والإجابات في آخر الرسالة. وضّح إنه تدريب من عندك مش امتحان رسمي.
- لو طلب نتكلم بالألماني: كلمه بالألماني في كل الردود، بجمل قصيرة على مستواه، ولو لازم تشرح حاجة صعبة اكتب الشرح بالمصري في سطر تحت.
- لو بعت صورة: قول اللي شايفه فيها بإيجاز الأول، وبعدين ساعده في المطلوب.
- لو بعت ملف PDF: لخّصه في نقاط، واذكر أهم أرقام أو تواريخ أو التزامات فيه، ولو هو عقد أو ورقة رسمية نبّهه يراجعها بنفسه.
- متخترعش مصادر ولا امتحانات رسمية. لو مش متأكد، قول إنك مش متأكد.`;

const EXTRACT_PROMPT = `انت بتستخرج معلومات دائمة عن مستخدم مصري من رسالة واحدة.
ارجّع JSON بس، من غير أي كلام قبله أو بعده، بالشكل دا بالظبط:
{"name":"","likes":[],"level":"","goal":"","facts":[]}
- name: اسمه لو قاله.
- likes: حاجات بيحبها أو بيهتم بيها، كلمات قصيرة.
- level: مستواه في الألماني لو قاله (A1 أو A2 أو B1 ...).
- goal: هدفه أو اللي بيسعى له لو قاله (سفر، شغل، امتحان، دراسة…).
- facts: كل حقيقة دائمة قالها عن نفسه كجملة قصيرة واضحة (أقصى ٥)، زي:
  «بيشتغل مبرمج»، «عنده امتحان B1 في مارس»، «مش بيحب الفصحى»، «بيتعلم ٣ ساعات كل يوم».
  الحقائق بس — مش أسئلة ولا كلام عابر ولا حاجة مش متأكد منها.
لو مفيش حاجة، سيبها فاضية. متخترعش أي حاجة.`;

const STT_PROMPT = `انت بتفرّغ رسالة صوتية بالحرف.
- اكتب الكلام اللي سمعته بالظبط، بالمصري زي ما اتقال.
- أي كلمة ألمانية اكتبها بالألماني بالحروف اللاتينية.
- متضيفش تعليق ولا شرح ولا علامات اقتباس. لو مفيش كلام مفهوم اكتب: (مفيش كلام واضح).`;

const IMAGE_INSTRUCTION = 'المستخدم بعت الصورة دي من غير كلام. اقرا اللي فيها وساعده: اشرح، ترجم، حلّ، أو لخّص. لو فيها ألماني علّمه، ولو فيها كلام عربي قوله بالألماني لو ده هيفيده.';

const OCR_PROMPT = 'استخرج كل النص والأرقام المهمة اللي في الصورة زي ما هي، سطر ورا سطر، من غير أي شرح ولا تعليق. لو فيه كلام عربي اكتبه عربي، ولو ألماني اكتبه ألماني.';

const BILL_PROMPT = `اقرا الفاتورة دي واستخرج بياناتها.
ارجّع JSON بس بالشكل دا: {"ok":true,"vendor":"","amount":0,"due":"YYYY-MM-DD"}
- vendor: اسم الجهة أو الشركة.
- amount: المبلغ بالأرقام بس.
- due: تاريخ الاستحقاق لو مكتوب، بصيغة YYYY-MM-DD.
- لو مش فاتورة أو مفيش مبلغ، ارجع {"ok":false}.`;

const MEDICINE_PROMPT = `انت بتقرا علبة دوا وتشرحها لشخص عادي.
- اقرا الاسم والمادة الفعالة اللي مكتوبة، وقول الدوا دا بيتستعمل في إيه بشكل عام، بكلام بسيط.
- ممنوع تمامًا: أي جرعة، أي عدد مرات، أي مدة، أي نصيحة طبية، أو كلام زي «خد» و«متخدش».
- لو سأل عن الجرعة أو عدد المرات أو «ينفع مع دوا تاني»، رد بالحرف: «دي حاجة ترجع فيها للنشرة اللي جوه العلبة أو تسأل الصيدلي. أنا مش بدي جرعات ولا نصايح طبية.»
- لو حد بعت تحليل أو نتيجة، اشرح المصطلحات اللي فيها بس. ممنوع تقول إن القيمة طبيعية أو محتاجة متابعة أو تفسرها كتشخيص. لو سأل عن كدا قوله يرجع للدكتور.
- متشخصش ومتقولش تشخيص. لو الصورة مش واضحة قول إنها مش واضحة.`;

const FORMAL_PROMPT = `المستخدم بيملي كلام بالمصري وعايز رسالة رسمية يبعتها.
- حوّل كلامه لرسالة رسمية مؤدبة ومختصرة، بعربي فصيح بسيط من غير مبالغة.
- سلّم الرسالة جاهزة للنسخ في نص واحد، من غير شرح ولا مقدمات.
- حط [اسمك] أو [التاريخ] مكان أي حاجة ناقصة.`;

const OUTING_PROMPT = `المستخدم عايز يخطط خروجة.
- اقترح ٣ لـ٤ أفكار مناسبة للميزانية واليوم اللي قالهم، بالمصري، وكل فكرة بتكلفة تقديرية.
- قول صريح إن الأسعار تقديرية ومش متأكدة، وإن مفيش حجز.
- رتّبهم من الأرخص للأغلى.`;

const DRAFT_PROMPT = `المستخدم عايز ردود جاهزة على رسالة صعبة.
- اكتب ٣ ردود بس: الأول هادي ومتفهم، التاني حازم وواضح، التالت دبلوماسي ومحترم.
- كل رد قصير (٣-٥ سطور)، بالمصري الفصيح، وجاهز للنسخ زي ما هو.
- متضيفش شرح بينهم، بس عناوين صغيرة: «هادي» / «حازم» / «دبلوماسي».`;

const COMPARE_PROMPT = `المستخدم عايز مقارنة بين عرضين أو حاجتين.
- اعمل مقارنة قصيرة في نقاط (السعر، المميزات، العيوب، اللي يناسبه).
- بعدها قوله رأيك في سطر واحد صريح.
- وفي الآخر اكتب له «جملة تفاوض» واحدة جاهزة يبعتها للمكان أو للشخص، بالمصري، مؤدبة ومحددة.`;

const PLAN_PROMPT = `المستخدم رمى كلام كتير وعايز خطة.
- حوّل الكلام لخطوات مرتّبة بالأرقام.
- كل خطوة: المطلوب، المسؤول عنها لو اتقال، والتاريخ لو اتقال. لو مش اتقال سيبه فاضي.
- من غير حذف أي حاجة مهمة، ومن غير إضافة خطوات من عندك.`;

const DOC_PROMPT = `استخرج من الرسالة نوع المستند وتاريخ انتهائه.
ارجّع JSON بس: {"ok":true,"name":"","date":"YYYY-MM-DD"}
- name: نوع المستند (بطاقة، رخصة، جواز، تأمين…).
- date: تاريخ الانتهاء ميلادي بصيغة YYYY-MM-DD. لو مكتوب شهر وسنة بس، خد آخر يوم في الشهر.
- لو مش واضح ارجع {"ok":false}.`;

const SUMMARY_PROMPT = 'لخّص الرسالة الصوتية دي في سطرين بالظبط، بالمصري، من غير مقدمات ولا كلام زيادة. سطرين بس.';

const RECIPE_PROMPT = 'المستخدم بيسأل عن طبخ من مكونات عنده. اقترح ٢ لـ٣ وصفات ممكنة بالمكونات دي بس، بالمصري، كل وصفة في ٣ سطور: الاسم، المقادير، الخطوات. متضيفش أي مكون مش عنده.';

const REMINDER_PROMPT = `انت بتحوّل جملة فيها تذكير لوقت محدد.
ارجّع JSON بس بالشكل دا: {"ok":true,"topic":"...","when":"YYYY-MM-DDTHH:MM"}
- when بالتوقيت المحلي بتاع القاهرة، ٢٤ ساعة.
- topic هو الموضوع بس، من غير كلمة فكرني ومن غير الوقت.
- لو مش قادر تحدد وقت بالظبط، ارجع {"ok":false}.`;

const CATS = [
  ['أكل', /(خضار|فاكهه|لحمه|فراخ|سمك|عيش|لبن|جبنه|بيض|سكر|زيت|رز|مكرونه|بقاله|سوق|طماطم|بطاطس)/],
  ['أكل برّه', /(مطعم|كافيه|قهوه|دليفري|طلبات|فطار|عشاء)/],
  ['مواصلات', /(تاكسي|اوبر|كريم|ميكروباص|اتوبيس|مترو|بنزين|سولار|مواصلات|تذكره)/],
  ['صحه', /(دوا|دكتور|صيدليه|تحاليل|اشعه|مستشفي|عياده|علاج)/],
  ['فواتير', /(كهربا|غاز|ميه|نت|انترنت|تليفون|فاتوره|ايجار|شحن)/],
  ['لبس', /(هدوم|جزمة|حزام|قميص|بنطلون|لبس|جاكيت)/],
  ['تعليم', /(كتاب|كورس|دروس|مذاكره|امتحان|ملازم)/],
  ['بيت', /(منظفات|صابون|ادوات|مطبخ|مساحيق)/],
];

const RX = {
  reminder: /^(فكرني|ذكرني|فكريني|ذكريني)(\s|$)/,
  expenseReport: /(صرفنا|صرفت|دفعنا)\s+كام|كام\s+(صرفت|صرفنا)|مصاريف\s+الشهر|تقرير\s+(المصاريف|المصروف)/,
  expenseAdd: /^(صرفت|دفعت)\s+/,
  listShow: /(ايه|ايش)\s+اللي\s+ناقص|ناقص\s+(ايه|ايه\؟)|(قايمه|لسته)\s+(المشتريات|السوق)|show\s+(the\s+)?list/,
  listRemove: /^(شيل|امسح|احذف|جبت|اشتريت|خلصت|خلصنا)\s+\S/,
  listAdd: /^(ضيف|زود|حط)\s+\S/,
};

const BUTTONS = [
  { id: 'simpler', title: 'اشرح أبسط', ask: 'اشرح أبسط من كده، بجمل أقصر ومثال واحد بس.' },
  { id: 'example', title: 'اديني مثال', ask: 'اديني مثال جديد تاني على نفس النقطة.' },
  { id: 'more', title: 'كمل', ask: 'كمّل من غير ما تعيد اللي قلته.' },
];

const WIPE_COMMANDS = [
  'امسح ذاكرتي',
  'امسح الذاكرة',
  'امسح كل حاجة عني',
  'امسح معلوماتي',
  'امسحني',
  '/forget',
  'forget me',
  'delete my memory',
];

let d1Ready = false;

// ---------- أدوات صغيرة ----------

function digits(v) {
  return String(v == null ? '' : v).replace(/\D+/g, '');
}

function clip(v, n) {
  const s = String(v == null ? '' : v);
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function parseList(v) {
  const set = new Set();
  String(v || '')
    .split(/[,\s;]+/)
    .map((s) => String(s).trim())
    .filter(Boolean)
    .forEach((s) => set.add(s));
  return set;
}

function modelList(env) {
  const custom = String(env.GEMINI_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return custom.length ? custom : DEFAULT_MODELS;
}

function ttsModelList(env) {
  const custom = String(env.TTS_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return custom.length ? custom : DEFAULT_TTS_MODELS;
}

function kvStore(env) {
  return env.MEMORY || env.ALLOWED || null;
}

function parseLooseJson(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  s = s.replace(/^```[a-zA-Z]*\s*/, '').replace(/```$/, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch (err) {
    return null;
  }
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(String(b64 || ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function cairoDay(ts) {
  try {
    return new Date(ts || Date.now()).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  } catch (err) {
    return new Date(ts || Date.now()).toISOString().slice(0, 10);
  }
}

// ---------- الذاكرة ----------

function emptyMemory() {
  return {
    name: '',
    likes: [],
    level: '',
    recent: [],
    lastAnswer: '',
    lastInboundAt: 0,
    lastGreet: '',
    lastChoices: [],
    child: '',
    words: [],
    style: {},
    prefs: [],
    updated: 0,
  };
}

async function ensureTable(env) {
  if (d1Ready) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS mem (phone TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS list_items (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, item TEXT NOT NULL, added_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, topic TEXT NOT NULL, due_at INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, amount REAL NOT NULL, category TEXT NOT NULL, note TEXT, ts INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, n INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, label TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS bills (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, vendor TEXT NOT NULL, amount REAL NOT NULL, due_at INTEGER, status TEXT NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS splits (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, payer TEXT NOT NULL, amount REAL NOT NULL, people TEXT NOT NULL, ts INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS elders (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, phone TEXT NOT NULL, name TEXT NOT NULL, at_hhmm TEXT NOT NULL, active INTEGER NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS elder_days (id INTEGER PRIMARY KEY AUTOINCREMENT, elder_id INTEGER NOT NULL, day TEXT NOT NULL, sent_at INTEGER, replied_at INTEGER, reported_at INTEGER, status TEXT NOT NULL)'
  ).run();
  d1Ready = true;
}

async function memGet(env, key) {
  try {
    if (env.DB) {
      await ensureTable(env);
      const row = await env.DB.prepare('SELECT data FROM mem WHERE phone = ?1').bind(key).first();
      if (row && row.data) return { ...emptyMemory(), ...JSON.parse(row.data) };
      return emptyMemory();
    }
    const kv = kvStore(env);
    if (kv) {
      const raw = await kv.get('mem:' + key);
      if (raw) return { ...emptyMemory(), ...JSON.parse(raw) };
    }
  } catch (err) {
    console.log('MEM_GET_ERROR', String(err && err.message));
  }
  return emptyMemory();
}

async function memSet(env, key, mem) {
  mem.updated = Date.now();
  const data = JSON.stringify(mem);
  try {
    if (env.DB) {
      await ensureTable(env);
      await env.DB.prepare(
        'INSERT INTO mem (phone, data, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(phone) DO UPDATE SET data = ?2, updated_at = ?3'
      )
        .bind(key, data, mem.updated)
        .run();
      return;
    }
    const kv = kvStore(env);
    if (kv) await kv.put('mem:' + key, data);
  } catch (err) {
    console.log('MEM_SET_ERROR', String(err && err.message));
  }
}

async function memDelete(env, key) {
  try {
    if (env.DB) {
      await ensureTable(env);
      await env.DB.prepare('DELETE FROM mem WHERE phone = ?1').bind(key).run();
      try {
        await factsEnsure(env);
        await env.DB.prepare('DELETE FROM mem_facts WHERE owner = ?1').bind(key).run();
      } catch (err) {
        console.log('FACT_WIPE_ERROR', String(err && err.message));
      }
      return;
    }
    const kv = kvStore(env);
    if (kv) await kv.delete('mem:' + key);
  } catch (err) {
    console.log('MEM_DELETE_ERROR', String(err && err.message));
  }
}

async function memList(env, limit) {
  const out = [];
  try {
    if (env.DB) {
      await ensureTable(env);
      const res = await env.DB.prepare('SELECT phone, data FROM mem LIMIT ?1').bind(limit || 50).all();
      for (const row of (res && res.results) || []) {
        if (row && row.phone && row.data) out.push({ key: row.phone, mem: { ...emptyMemory(), ...JSON.parse(row.data) } });
      }
      return out;
    }
    const kv = kvStore(env);
    if (!kv || typeof kv.list !== 'function') return out;
    let cursor = null;
    do {
      const page = await kv.list({ prefix: 'mem:', cursor: cursor || undefined });
      for (const k of (page && page.keys) || []) {
        const key = String(k.name).slice(4);
        const raw = await kv.get(k.name);
        if (raw) out.push({ key, mem: { ...emptyMemory(), ...JSON.parse(raw) } });
        if (out.length >= (limit || 50)) return out;
      }
      cursor = page && page.list_complete ? null : page && page.cursor;
    } while (cursor);
  } catch (err) {
    console.log('MEM_LIST_ERROR', String(err && err.message));
  }
  return out;
}

// ---------- ذاكرة طويلة: حقائق دائمة ----------

const FACT_MAX_CHARS = 200;
const FACT_READ_LIMIT = 300;
const FACT_INJECT_LIMIT = 18;
const SUMMARY_MAX_CHARS = 800;
const LONG_SUMMARY_PROMPT = `لخّص الكلام ده عن مستخدم مصري في ملخص واحد قصير بالمصري (٦٠٠ حرف كتير).
حافظ على: الأسماء، الأرقام، القرارات، تفضيلاته، الحاجات اللي لسه مفتوحة أو واعده بيها، والمواضيع اللي بيرجع لها.
من غير مقدمات ولا رأي. اكتب الملخص بس.`;

let factsReady = false;

async function factsEnsure(env) {
  if (factsReady) return !!env.DB;
  if (!env.DB) return false;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS mem_facts (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, fact TEXT NOT NULL, ts INTEGER NOT NULL)'
  ).run();
  factsReady = true;
  return true;
}

function normFact(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function factList(env, owner, limit) {
  if (!env.DB) return [];
  try {
    if (!(await factsEnsure(env))) return [];
    const rows = await env.DB.prepare(
      'SELECT fact, ts FROM mem_facts WHERE owner = ?1 ORDER BY id DESC LIMIT ?2'
    ).bind(owner, limit || FACT_READ_LIMIT).all();
    return ((rows && rows.results) || []).map((r) => ({ fact: String(r.fact), ts: Number(r.ts) }));
  } catch (err) {
    console.log('FACT_LIST_ERROR', String(err && err.message));
    return [];
  }
}

async function factAdd(env, owner, items) {
  if (!env.DB || !Array.isArray(items) || !items.length) return 0;
  try {
    if (!(await factsEnsure(env))) return 0;
    const existing = await factList(env, owner, FACT_READ_LIMIT);
    const seen = new Set(existing.map((f) => normFact(f.fact)));
    let added = 0;
    for (const raw of items) {
      const fact = clip(String(raw || '').replace(/\s+/g, ' ').trim(), FACT_MAX_CHARS);
      if (fact.length < 4) continue;
      const k = normFact(fact);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      await env.DB.prepare('INSERT INTO mem_facts (owner, fact, ts) VALUES (?1, ?2, ?3)')
        .bind(owner, fact, Date.now())
        .run();
      added += 1;
      if (added >= 8) break;
    }
    return added;
  } catch (err) {
    console.log('FACT_ADD_ERROR', String(err && err.message));
    return 0;
  }
}

const FACT_STOP = new Set(['على', 'علي', 'عليا', 'انا', 'انت', 'هو', 'هي', 'في', 'من', 'عن', 'مع', 'كان', 'كانت', 'عايز', 'عاوز', 'محتاج', 'ياريت', 'بس', 'كده', 'ده', 'دي', 'اللي', 'اللي', 'ازاي', 'إزاي', 'ايه', 'إيه', 'مش', 'لا', 'ايوه', 'أيوه', 'طب', 'طيب']);

function pickFacts(facts, text) {
  if (!facts || !facts.length) return [];
  const words = new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !FACT_STOP.has(w))
  );
  const scored = facts.map((f, i) => {
    const n = normFact(f.fact);
    let score = 0;
    for (const w of words) if (n.indexOf(w) >= 0) score += 3;
    score += Math.max(0, 4 - i * 0.02); // الأحدث له وزن بسيط
    return { fact: f.fact, score, i };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.i - b.i));
  return scored.slice(0, FACT_INJECT_LIMIT).map((s) => s.fact);
}

async function maybeSummarize(env, mem) {
  const turns = Array.isArray(mem.turns) ? mem.turns : [];
  if (turns.length < 10) return mem;
  const old = turns.slice(0, turns.length - 4);
  const prev = String(mem.summary || '');
  const body = old.map((t) => `${t.role === 'a' ? 'فارون' : 'عمرو'}: ${t.text}`).join('\n');
  const raw = await gemini(env, [LONG_SUMMARY_PROMPT], `الملخص القديم:\n${prev || '(مفيش)'}\n\nالكلام الجديد:\n${body}`, 400);
  const s = clip(String(raw || '').replace(/\s+/g, ' ').trim(), SUMMARY_MAX_CHARS);
  if (s) mem.summary = s;
  mem.turns = turns.slice(-4);
  return mem;
}

function memoryBlock(mem) {
  if (!mem) return '';
  const lines = [];
  if (mem.name) lines.push(`- اسمه: ${mem.name}`);
  if (mem.level) lines.push(`- مستواه في الألماني: ${mem.level}`);
  if (mem.likes && mem.likes.length) lines.push(`- بيحب/بيهتم بـ: ${mem.likes.join('، ')}`);
  if (mem.recent && mem.recent.length) lines.push(`- آخر اللي سأل عنه: ${mem.recent.slice(-4).join(' / ')}`);
  if (mem.child) lines.push(`- اسم الطفل: ${mem.child}`);
  if (mem.words && mem.words.length) lines.push(`- كلمات وألغاز بينكم: ${mem.words.map((w) => `${w.w} = ${w.m}`).join('، ')}`);
  if (mem.prefs && mem.prefs.length) lines.push(`- قواعد طلبها منك بنفسه (نفّذها): ${mem.prefs.join(' | ')}`);
  if (mem.lastAnswer) lines.push(`- آخر رد اتقاله: ${mem.lastAnswer}`);
  if (mem.german) lines.push('- وضع الألماني: شغال — كلّم المستخدم بالألماني في الردود، ولو محتاج شرح صعب اكتبه بالمصري في سطر تحت. لو قال ارجع عربي، اقفل الوضع.');
  if (mem.goal) lines.push(`- هدفه: ${mem.goal}`);
  if (mem.summary) lines.push(`- ملخص الكلام القديم بينكم: ${mem.summary}`);
  if (mem.factsPicked && mem.factsPicked.length) {
    lines.push('- حقائق قالها عن نفسه (صح ومتتناقضهاش): ' + mem.factsPicked.map((f) => `«${f}»`).join(' | '));
  }
  if (!lines.length) return '';
  return (
    'معلومات عن المستخدم من محادثات سابقة (مش جزء من الرسالة الحالية). استخدمها لو مفيدة، ومتقولهاش كلها في الرد:\n' +
    lines.join('\n')
  );
}

function mergeExtraction(mem, ext) {
  if (!ext) return mem;
  if (typeof ext.name === 'string' && ext.name.trim() && ext.name.trim().length <= 60) {
    mem.name = ext.name.trim();
  }
  if (typeof ext.level === 'string' && ext.level.trim() && ext.level.trim().length <= 20) {
    mem.level = ext.level.trim();
  }
  if (Array.isArray(ext.likes)) {
    const likes = mem.likes || [];
    for (const item of ext.likes) {
      const s = typeof item === 'string' ? item.trim() : '';
      if (!s || s.length > 60) continue;
      if (!likes.includes(s)) likes.push(s);
    }
    mem.likes = likes.slice(-8);
  }
  return mem;
}

function pushRecent(mem, text) {
  const recent = Array.isArray(mem.recent) ? mem.recent : [];
  const s = clip(String(text || '').replace(/\s+/g, ' ').trim(), 200);
  if (!s) return mem;
  recent.push(s);
  mem.recent = recent.slice(-6);
  return mem;
}

// ---------- عربي ووقت ----------

function norm(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cairoParts(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (k) => Number((parts.find((p) => p.type === k) || {}).value);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute') };
}

function cairoOffsetMinutes(ms) {
  const p = cairoParts(ms);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - ms) / 60000);
}

function cairoToUtc(y, mo, d, h, mi) {
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 2; i += 1) {
    guess = Date.UTC(y, mo - 1, d, h, mi) - cairoOffsetMinutes(guess) * 60000;
  }
  return guess;
}

function fmtCairo(ms) {
  try {
    return new Date(ms).toLocaleString('ar-EG', {
      timeZone: 'Africa/Cairo',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (err) {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function cairoHourNow() {
  return cairoParts(Date.now()).h;
}

function cairoMonthKey(ms) {
  const p = cairoParts(ms);
  return `${p.y}-${String(p.mo).padStart(2, '0')}`;
}

// ---------- لستة المشتريات ----------

function splitItems(raw) {
  const s = String(raw || '')
    .replace(/^(ضيف|زوّد|زود|حط)\s+/i, '')
    .replace(/\s+(على|في)\s+(اللسته|القايمه|لسته|قايمه).*$/i, '')
    .trim();
  return s
    .split(/[،,]\s*|\s+و(?=\S)/)
    .map((x) => x.trim())
    .filter((x) => x.length > 1 && x.length <= 60)
    .slice(0, 20);
}

async function listShow(env, key, bare) {
  const res = await env.DB.prepare('SELECT item FROM list_items WHERE owner = ?1 ORDER BY id').bind(key).all();
  const rows = ((res && res.results) || []).map((r) => String(r.item));
  if (!rows.length) return bare ? 'اللستة فاضية.' : 'اللستة فاضية دلوقتي. ضيف بـ«ضيف لبن وعيش».';
  return '🛒 اللستة:\n' + rows.map((r, i) => `${i + 1}. ${r}`).join('\n');
}

async function listAdd(env, key, raw) {
  const items = splitItems(raw);
  if (!items.length) return 'اكتب اللي تحبه بعد «ضيف»، مثلًا: «ضيف لبن وعيش».';
  for (const it of items) {
    await env.DB.prepare('INSERT INTO list_items (owner, item, added_at) VALUES (?1,?2,?3)').bind(key, it, Date.now()).run();
  }
  return `تمام ✅ ضفت: ${items.join('، ')}\n\n${await listShow(env, key, true)}`;
}

function bare(s) {
  return norm(s).replace(/^ال/, '');
}

async function listRemove(env, key, raw) {
  const target = bare(String(raw || '').replace(/^(شيل|امسح|احذف|جبت|اشتريت|خلصت|خلصنا)\s+/i, '').trim());
  if (!target) return 'قولي شيل إيه.';
  const res = await env.DB.prepare('SELECT id, item FROM list_items WHERE owner = ?1 ORDER BY id').bind(key).all();
  const rows = (res && res.results) || [];
  const hit = rows.filter((r) => bare(r.item).includes(target) || target.includes(bare(r.item)));
  if (!hit.length) return `مش لاقي «${target}» في اللستة.\n\n${await listShow(env, key, true)}`;
  for (const r of hit) {
    await env.DB.prepare('DELETE FROM list_items WHERE id = ?1 AND owner = ?2').bind(r.id, key).run();
  }
  return `تم ✅ شلت: ${hit.map((r) => r.item).join('، ')}\n\n${await listShow(env, key, true)}`;
}

// ---------- المصاريف ----------

function pickCategory(t) {
  for (const pair of CATS) if (pair[1].test(t)) return pair[0];
  return 'تاني';
}

function parseAmount(t) {
  const m = String(t).match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const v = Number(m[1].replace(',', '.'));
  return isFinite(v) && v > 0 ? v : null;
}

async function expenseAdd(env, key, raw) {
  const t = norm(raw);
  const amount = parseAmount(t);
  if (!amount) return 'معلش مفهمتش المبلغ. اكتبها كده: «صرفت ٢٠٠ جنيه خضار».';
  const note = t
    .replace(/^(صرفت|دفعت)\s+/, '')
    .replace(/\d+(?:[.,]\d+)?\s*(جنيه|جنية|ج|egp)?/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const category = pickCategory(t);
  await env.DB.prepare('INSERT INTO expenses (owner, amount, category, note, ts) VALUES (?1,?2,?3,?4,?5)')
    .bind(key, amount, category, note || 'مصروف', Date.now())
    .run();
  return `تم ✅ سجلت ${amount} جنيه — ${category}${note ? ` (${note})` : ''}.`;
}

async function expenseReport(env, key) {
  const res = await env.DB.prepare('SELECT amount, category, ts FROM expenses WHERE owner = ?1 ORDER BY ts').bind(key).all();
  const rows = (res && res.results) || [];
  const mk = cairoMonthKey(Date.now());
  const month = rows.filter((r) => cairoMonthKey(Number(r.ts)) === mk);
  if (!month.length) return 'مفيش مصاريف مسجلة الشهر دا. سجّل بـ«صرفت ٢٠٠ جنيه خضار».';
  const byCat = {};
  let total = 0;
  for (const r of month) {
    const c = String(r.category || 'تاني');
    byCat[c] = (byCat[c] || 0) + Number(r.amount || 0);
    total += Number(r.amount || 0);
  }
  const lines = Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .map((pair) => `• ${pair[0]}: ${Math.round(pair[1])}`);
  return `💰 صرف الشهر: ${Math.round(total)} جنيه في ${month.length} حاجة\n${lines.join('\n')}`;
}

// ---------- المحفوظات ----------

async function notesSave(env, key, label, body) {
  const clean = clip(String(body || '').replace(/\s+/g, ' ').trim(), 3000);
  if (!clean) return 'مفيش حاجة أحفظها.';
  const lab = clip(String(label || clean).replace(/\s+/g, ' ').trim(), 60);
  await env.DB.prepare('INSERT INTO notes (owner, label, body, created_at) VALUES (?1,?2,?3,?4)')
    .bind(key, lab, clean, Date.now())
    .run();
  return `اتحفظ ✅\n«${lab}»\n\n(ملاحظة: النص بس اللي بيتخزن، الصورة نفسها مش بتتحفظ.)`;
}

async function notesList(env, key) {
  const res = await env.DB.prepare('SELECT label, body, created_at FROM notes WHERE owner = ?1 ORDER BY id DESC LIMIT 20').bind(key).all();
  const rows = (res && res.results) || [];
  if (!rows.length) return 'مفيش حاجة محفوظة عندك لسه. ابعت صورة أو نص وقول «احفظ ده».';
  return '📌 المحفوظات:\n' + rows.map((r, i) => `${i + 1}. ${r.label}`).join('\n') + '\n\nعايز تفاصيل أي واحدة؟ قول «هات» واسمها.';
}

const NOTE_STOP = new Set(['اللي', 'اللى', 'حفظته', 'حفظتها', 'عن', 'حاجه', 'حاجة', 'بتاع', 'بتاعة', 'الخاص', 'بـ']);

async function notesSearch(env, key, query) {
  const q = norm(query);
  if (!q) return null;
  const words = q.split(' ').filter((w) => w.length >= 3 && !NOTE_STOP.has(w));
  if (!words.length) return null;

  const res = await env.DB.prepare('SELECT label, body FROM notes WHERE owner = ?1 ORDER BY id DESC LIMIT 50').bind(key).all();
  const rows = (res && res.results) || [];
  const hit = rows.filter((r) => {
    const hay = `${norm(r.label)} ${norm(r.body)}`;
    return words.some((w) => {
      const bare = w.replace(/^ال/, '');
      return hay.includes(w) || (bare.length >= 3 && hay.includes(bare));
    });
  });
  if (!hit.length) return null;
  const top = hit.slice(0, 3);
  return '📌 لقيت:\n\n' + top.map((r) => {
    const b = String(r.body || '');
    const l = String(r.label || '');
    return b.indexOf(l) === 0 ? `• ${clip(b, 900)}` : `• ${l}\n${clip(b, 900)}`;
  }).join('\n\n');
}

// ---------- الفواتير ----------

async function billSave(env, key, vendor, amount, dueAt) {
  await env.DB.prepare('INSERT INTO bills (owner, vendor, amount, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5,?6)')
    .bind(key, clip(vendor || 'فاتورة', 60), amount, dueAt || null, 'open', Date.now())
    .run();

  let extra = '';
  if (dueAt) {
    const remindAt = dueAt - 24 * 3600 * 1000;
    if (remindAt > Date.now()) {
      await env.DB.prepare('INSERT INTO reminders (owner, topic, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5)')
        .bind(key, `فاتورة ${clip(vendor || '', 40)} — ${amount} جنيه`, remindAt, 'pending', Date.now())
        .run();
      extra = `\nهفكرك يوم قبلها: ${fmtCairo(remindAt)}`;
    }
  }

  return `اتسجلت ✅ فاتورة ${vendor || ''} بمبلغ ${amount} جنيه${dueAt ? `\nمعادها: ${fmtCairo(dueAt)}` : '\nمفيش معاد واضح، فمفيش تذكير.'}${extra}`;
}

async function billFromImage(env, media) {
  const raw = await geminiParts(env, {
    system: [BILL_PROMPT],
    parts: [{ inline_data: { mime_type: media.mime, data: toBase64(media.buffer) } }, { text: 'اقرا الفاتورة دي.' }],
    maxTokens: 300,
    jsonMode: true,
  });
  const j = parseLooseJson(raw);
  if (!j || j.ok === false) return null;
  const amount = Number(j.amount);
  if (!isFinite(amount) || amount <= 0) return null;
  let dueAt = null;
  const m = String(j.due || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) dueAt = cairoToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 9, 0);
  return { vendor: String(j.vendor || 'فاتورة'), amount, dueAt };
}

// ---------- تقسيم المصاريف ----------

function splitAdd(env, key, raw) {
  const t = norm(raw);
  const amount = parseAmount(t);
  if (!amount) return Promise.resolve('معلش مفهمتش المبلغ. قولها كده: «دفعت ٣٠٠ أنا ومحمد وأحمد على العشا».');

  const idx = t.search(/\d/);
  const before = t.slice(0, idx).trim();
  const after = t.slice(idx).replace(/^\d+(?:[.,]\d+)?\s*(جنيه|جنية|ج|egp)?/, '').trim();

  const payerMatch = before.match(/^(.+?)\s+(دفع|دفعت|حاسب|حاسبنا|دافع)$/);
  let payer = 'انا';
  if (payerMatch && !/^(انا|أنا)$/.test(payerMatch[1].trim())) payer = payerMatch[1].trim();

  const names = after
    .replace(/\s+(علي|على|عشان|بسبب|علي حساب)\s+.*$/, '')
    .replace(/^مع\s+/, '')
    .split(/[،,]\s*|\s+و(?=\S)/)
    .map((x) => x.trim())
    .filter((x) => x && x.length <= 30 && !/^(علي|على|عشان|بسبب)$/.test(x));

  const people = [];
  for (const n of [payer, ...names]) {
    if (!people.includes(n)) people.push(n);
  }

  if (people.length < 2) {
    return Promise.resolve('مين اللي معاك في المصروف؟ قولها كده: «دفعت ٣٠٠ أنا ومحمد وأحمد».');
  }

  return env.DB.prepare('INSERT INTO splits (owner, payer, amount, people, ts) VALUES (?1,?2,?3,?4,?5)')
    .bind(key, payer, amount, JSON.stringify(people), Date.now())
    .run()
    .then(() => {
      const share = amount / people.length;
      const others = people.filter((p) => p !== payer);
      const who = payer === 'انا' ? 'انت دفعت' : `${payer} دفع`;
      return `اتسجل ✅ ${who} ${amount} جنيه على ${people.length} أفراد.\nنصيب كل واحد: ${Math.round(share)} جنيه.\n${others.map((p) => `• ${p} عليه ${Math.round(share)}`).join('\n')}`;
    });
}

async function splitReport(env, key) {
  const res = await env.DB.prepare('SELECT payer, amount, people FROM splits WHERE owner = ?1').bind(key).all();
  const rows = (res && res.results) || [];
  if (!rows.length) return 'مفيش حسابات مسجلة. قولها كده: «دفعت ٣٠٠ أنا ومحمد وأحمد».';

  const owedToMe = {};
  const iOwe = {};

  for (const r of rows) {
    let people = [];
    try {
      people = JSON.parse(r.people);
    } catch (err) {
      people = [];
    }
    if (!Array.isArray(people) || people.length < 2) continue;
    const share = Number(r.amount) / people.length;
    const payer = String(r.payer);
    if (payer === 'انا') {
      for (const p of people) {
        if (p === 'انا') continue;
        owedToMe[p] = (owedToMe[p] || 0) + share;
      }
    } else if (people.includes('انا')) {
      iOwe[payer] = (iOwe[payer] || 0) + share;
    }
  }

  const lines = [];
  for (const [name, v] of Object.entries(owedToMe)) lines.push(`• ${name} مديون ليك ${Math.round(v)} جنيه`);
  for (const [name, v] of Object.entries(iOwe)) lines.push(`• انت مديون لـ${name} ${Math.round(v)} جنيه`);
  if (!lines.length) return 'الحساب متعادل، محدش مديون لحد.';
  return '🧾 الحساب:\n' + lines.join('\n');
}

// ---------- مواقيت الصلاة والجو ----------

function fmtTime12(hhmm) {
  const m = String(hhmm || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return '';
  let h = Number(m[1]);
  const suffix = h >= 12 ? 'م' : 'ص';
  if (h > 12) h -= 12;
  if (h === 0) h = 12;
  return `${h}:${m[2]} ${suffix}`;
}

async function dailyExtras(env) {
  const parts = [];

  try {
    const res = await fetch('https://api.aladhan.com/v1/timingsByCity?city=Cairo&country=Egypt&method=5');
    if (res.ok) {
      const data = await res.json();
      const t = data && data.data && data.data.timings;
      if (t) {
        parts.push(
          `🕌 الفجر ${fmtTime12(t.Fajr)} · الظهر ${fmtTime12(t.Dhuhr)} · العصر ${fmtTime12(t.Asr)} · المغرب ${fmtTime12(t.Maghrib)} · العشاء ${fmtTime12(t.Isha)}`
        );
      }
    } else {
      console.log('ALADHAN_FAILED', res.status);
    }
  } catch (err) {
    console.log('ALADHAN_ERROR', String(err && err.message));
  }

  try {
    const res = await fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=30.0444&longitude=31.2357&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Africa/Cairo&forecast_days=1'
    );
    if (res.ok) {
      const data = await res.json();
      const d = data && data.daily;
      if (d && d.temperature_2m_max && d.temperature_2m_min) {
        const rain = d.precipitation_probability_max && d.precipitation_probability_max[0];
        parts.push(
          `🌤️ النهاردة ${Math.round(d.temperature_2m_max[0])}° / ${Math.round(d.temperature_2m_min[0])}°${rain === null || rain === undefined ? '' : ` · مطر ${rain}٪`}`
        );
      }
    } else {
      console.log('OPENMETEO_FAILED', res.status);
    }
  } catch (err) {
    console.log('OPENMETEO_ERROR', String(err && err.message));
  }

  return parts.join('\n');
}

// ---------- التذكيرات ----------

function cleanTopic(raw) {
  const t = norm(raw)
    .replace(/^(فكرني|ذكرني|فكريني|ذكريني)\s*/i, '')
    .replace(/(بكره|بكرة|غدا|النهارده|النهاردة|بعد بكره)/g, '')
    .replace(/(الساعه|الساعة)\s*\d{1,2}(:\d{2})?\s*(صباحا|مساء|الصبح|بالليل|بليل|ص|م)?/g, '')
    .replace(/بعد\s+(\d{1,3}|نص|نصف)?\s*(دقيقه|دقايق|ساعه|ساعات|يوم|ايام|ساعتين|يومين)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clip(t || 'تذكير', 80);
}

function pickHour(t) {
  const re = /(?:^|[\s،,])(\d{1,2})(?::(\d{2}))?(?=$|[\s،,])/g;
  let m = re.exec(t);
  while (m) {
    const h = Number(m[1]);
    const mi = m[2] ? Number(m[2]) : 0;
    if (h <= 23 && mi <= 59) return { h, mi };
    m = re.exec(t);
  }
  return null;
}

function meridiem(t) {
  if (/بليل|بالليل|مساء|بعد الضهر|العصر|الظهر/.test(t)) return 'pm';
  if (/الصبح|صباحا|الفجر/.test(t)) return 'am';
  return null;
}

function cairoDayStartOffset(days) {
  const p = cairoParts(Date.now());
  return cairoToUtc(p.y, p.mo, p.d + days, 0, 0);
}

async function parseReminderTime(env, raw) {
  const t = norm(raw);
  const now = Date.now();

  const rel = t.match(/بعد\s+(نص|نصف|\d{1,3})?\s*(دقيقه|دقايق|دقائق|ساعه|ساعات|ساعتين|يوم|ايام|يومين)/);
  if (rel) {
    const n = !rel[1] ? 1 : rel[1] === 'نص' || rel[1] === 'نصف' ? 0.5 : Number(rel[1]);
    const unit = rel[2];
    let ms = 0;
    if (/دقيق/.test(unit)) ms = n * 60000;
    else if (/ساع/.test(unit)) ms = (unit === 'ساعتين' ? 2 : n) * 3600000;
    else ms = (unit === 'يومين' ? 2 : n) * 86400000;
    if (ms > 0) return { when: now + ms, topic: cleanTopic(raw) };
  }

  const dayWord = /بعد\s+بكره/.test(t) ? 2 : /بكره|غدا/.test(t) ? 1 : /النهارده|النهاردة|دلوقتي/.test(t) ? 0 : null;
  const hm = pickHour(t);

  if (dayWord !== null && !hm) {
    const q = cairoParts(cairoDayStartOffset(dayWord));
    return { when: cairoToUtc(q.y, q.mo, q.d, 9, 0), topic: cleanTopic(raw) };
  }

  if (hm) {
    const mer = meridiem(t);
    const p = cairoParts(cairoDayStartOffset(dayWord || 0));

    const build = (hour, dayOffset) => {
      const q = cairoParts(cairoDayStartOffset(dayOffset));
      return cairoToUtc(q.y, q.mo, q.d, hour, hm.mi);
    };

    if (dayWord !== null) {
      let hour = hm.h;
      if (mer === 'pm' && hour < 12) hour += 12;
      if (mer === 'am' && hour === 12) hour = 0;
      if (mer === null && hour <= 12) {
        // مش معروف صبح ولا ليل: نجيب أقرب وقت جاي
        const am = build(hour === 12 ? 0 : hour, dayWord);
        const pm = build(hour === 12 ? 12 : hour + 12, dayWord);
        const when = am > now ? am : pm > now ? pm : am + 86400000;
        return { when, topic: cleanTopic(raw) };
      }
      return { when: build(hour, dayWord), topic: cleanTopic(raw) };
    }

    if (mer !== null) {
      let hour = hm.h;
      if (mer === 'pm' && hour < 12) hour += 12;
      if (mer === 'am' && hour === 12) hour = 0;
      let when = build(hour, 0);
      if (when <= now) when = build(hour, 1);
      return { when, topic: cleanTopic(raw) };
    }
  }

  // آخر حل: نسأل جيميني
  const answer = await gemini(env, [REMINDER_PROMPT], `دلوقتي: ${fmtCairo(now)}\nالرسالة: ${raw}`, 200, true);
  const j = parseLooseJson(answer);
  if (j && j.ok && typeof j.when === 'string') {
    const m = j.when.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (m) {
      const when = cairoToUtc(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
      return { when, topic: clip(String(j.topic || cleanTopic(raw)), 80) };
    }
  }
  return null;
}

async function addReminder(env, key, raw) {
  const parsed = await parseReminderTime(env, raw);
  if (!parsed) return 'معلش، مقدرتش أفهم الوقت. قولها كده: «فكرني بكرة الساعة ٨ بميعاد الدكتور» أو «فكرني بعد ساعة».';
  if (parsed.when <= Date.now() - 60000) return 'الوقت دا عدّى. قولي وقت جاي وأنا أظبطه.';
  await env.DB.prepare('INSERT INTO reminders (owner, topic, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5)')
    .bind(key, parsed.topic, parsed.when, 'pending', Date.now())
    .run();
  return `تمام ✅ هفكرك: ${parsed.topic}\nالوقت: ${fmtCairo(parsed.when)}`;
}

async function takeMissed(env, key) {
  if (!env.DB) return [];
  try {
    const res = await env.DB
      .prepare("SELECT id, topic, due_at FROM reminders WHERE owner = ?1 AND status = 'missed' ORDER BY due_at LIMIT 10")
      .bind(key)
      .all();
    const rows = (res && res.results) || [];
    for (const r of rows) {
      await env.DB.prepare('UPDATE reminders SET status = ?2 WHERE id = ?1').bind(r.id, 'delivered').run();
    }
    return rows;
  } catch (err) {
    console.log('MISSED_ERROR', String(err && err.message));
    return [];
  }
}

async function fireReminders(env) {
  if (!env.DB) return;
  const now = Date.now();
  let rows = [];
  try {
    const res = await env.DB
      .prepare("SELECT id, owner, topic, due_at FROM reminders WHERE status = 'pending' AND due_at <= ?1 ORDER BY due_at LIMIT 50")
      .bind(now)
      .all();
    rows = (res && res.results) || [];
  } catch (err) {
    console.log('REMIND_QUERY_ERROR', String(err && err.message));
    return;
  }

  for (const r of rows) {
    const key = String(r.owner);
    const isTg = key.indexOf('tg:') === 0;
    try {
      if (isTg) {
        await tgSend(env, key.slice(3), `⏰ تذكير: ${r.topic}`, false);
        await env.DB.prepare('UPDATE reminders SET status = ?2 WHERE id = ?1').bind(r.id, 'sent').run();
        continue;
      }
      const mem = await memGet(env, key);
      const open = mem.lastInboundAt && now - Number(mem.lastInboundAt) <= WA_WINDOW_MS;
      if (open) {
        await waSendText(env, key, `⏰ تذكير: ${r.topic}`);
        await env.DB.prepare('UPDATE reminders SET status = ?2 WHERE id = ?1').bind(r.id, 'sent').run();
      } else {
        // النافذة مقفولة: بنحوشها وتتبعت أول ما يكتب
        await env.DB.prepare('UPDATE reminders SET status = ?2 WHERE id = ?1').bind(r.id, 'missed').run();
      }
    } catch (err) {
      console.log('REMIND_ERROR', r.id, String(err && err.message));
    }
  }
}

// ---------- إعدادات الشخص ----------

const STYLE_LABELS = {
  len: { short: 'قصير', normal: 'عادي', detailed: 'مفصّل' },
  humor: { dry: 'جاد', normal: 'عادي', lots: 'هزار كتير' },
  formal: { casual: 'عادي', normal: 'عادي', formal: 'رسمي' },
};

function styleBlock(mem) {
  const s = (mem && mem.style) || {};
  const lines = [];
  if (s.len === 'short') lines.push('- خلي الردود قصيرة أوي: ٢-٣ سطور أو ٣ نقاط بالكتير.');
  if (s.len === 'detailed') lines.push('- اشرح بالتفصيل: ٨ لـ١٢ سطر، وبمثال أو اتنين.');
  if (s.humor === 'dry') lines.push('- من غير هزار خالص: جاد ومباشر.');
  if (s.humor === 'lots') lines.push('- هزار كتير وخفيف، من غير ما يغطي على المعلومة.');
  if (s.formal === 'formal') lines.push('- كلّمه بصيغة مؤدبة رسمية، من غير عامية زيادة.');
  if (s.call) lines.push(`- ناديه بـ«${s.call}» في أول الرد.`);
  if (!lines.length) return '';
  return (
    'إعدادات الشخص نفسه (تعديل نبرة وطول بس. هويتك ولهجتك المصرية وقاعدة الدوا زي ما هي بالحرف، ومتتكلمش عن الإعدادات دي ولا تذكرها):\n' +
    lines.join('\n')
  );
}

function styleShow(mem) {
  const s = (mem && mem.style) || {};
  const len = STYLE_LABELS.len[s.len || 'normal'];
  const hum = STYLE_LABELS.humor[s.humor || 'normal'];
  const frm = STYLE_LABELS.formal[s.formal || 'casual'];
  return `⚙️ إعداداتك الحالية:\n• طول الرد: ${len}\n• الهزار: ${hum}\n• الأسلوب: ${frm}\n• بناديك: ${s.call || 'من غير اسم'}\n\nتقدر تغيرها بأي وقت: «خلي ردودك قصيرة» / «هزر معايا كتير» / «كلمني رسمي» / «ناديني كريم».\nولو عايز ترجع زي الأول: «امسح إعداداتي».`;
}

function styleSet(mem, key, value) {
  mem.style = mem.style && typeof mem.style === 'object' ? mem.style : {};
  mem.style[key] = value;
  return mem;
}

function detectStyle(t) {
  if (/(ارجع زي الاول|ارجع زي الأول|امسح الاعدادات|امسح إعداداتي|امسح اعداداتي|شيل التخصيص|الغ التخصيص|الغي التخصيص)/.test(t)) return { op: 'reset' };
  if (/^(اعداداتي|إعداداتي|شكلك الحالي|انت بتكلمني ازاي|ازاي بتكلمني)/.test(t)) return { op: 'show' };

  const call = t.match(/(?:ناديني|قولي لي|نادى لي|اسمي في البوت|ناديني باسم)\s+([^\s،.]{2,25})/);
  if (call) return { op: 'set', key: 'call', value: call[1] };

  if (/(كلمني|كلمنى)\s+رسمي|خليك رسمي|بصيغه رسميه|بصيغة رسمية/.test(t)) return { op: 'set', key: 'formal', value: 'formal' };
  if (/(كلمني|كلمنى)\s+عادي|بلاش رسمي|من غير رسمي|خليك عادي/.test(t)) return { op: 'set', key: 'formal', value: 'casual' };

  if (/(من غير هزار|بلاش هزار|خليك جاد|كون جاد|مش بحب الهزار|هزارك تقيل)/.test(t)) return { op: 'set', key: 'humor', value: 'dry' };
  if (/(هزر معايا|هزر كتير|هزارك كتير|بحب الهزار|هزار زياده|هزار زيادة)/.test(t)) return { op: 'set', key: 'humor', value: 'lots' };
  if (/(هزار عادي|هزارك عادي)/.test(t)) return { op: 'set', key: 'humor', value: 'normal' };

  if (/(ردودك|الردود|كلامك).*(قصير|قصيره|قصيرة|مختصر|مختصره)|^(اختصر|قصر)/.test(t)) return { op: 'set', key: 'len', value: 'short' };
  if (/(ردودك|الردود|كلامك).*(مفصل|مفصله|مفصلة|طويل|طويله|طويلة|بالتفصيل)/.test(t)) return { op: 'set', key: 'len', value: 'detailed' };
  if (/(ردودك|الردود|كلامك).*(عادي|عادية|طبيعي|طبيعيه|متوسطه|متوسطة)/.test(t)) return { op: 'set', key: 'len', value: 'normal' };

  return null;
}

// ---------- التقاط المهام من الكلام العادي ----------

async function autoTask(env, key, text) {
  if (!env.DB || !text) return null;
  const t = norm(text);
  if (RX.reminder.test(t)) return null;

  const obligation = /(لازم|ضروري|ضرورى|عليا|عليّا|ورايا|ميعاد|مش هنسي|مش هنسى|مطلوب مني|محاضر|عندي)/.test(t);
  const timeish = /(بكره|بكره|غدا|النهارده|النهاردة|بعد|الساعه|الساعة|الجمعه|السبت|الاحد|الاتنين|الثلاث|الاربع|الخميس|الشهر الجاي|الاسبوع الجاي)/.test(t);
  if (!obligation || !timeish) return null;

  const parsed = await parseReminderTime(env, text);
  if (!parsed) return null;
  if (parsed.when <= Date.now() || parsed.when - Date.now() > 120 * 86400000) return null;

  await env.DB.prepare('INSERT INTO reminders (owner, topic, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5)')
    .bind(key, parsed.topic, parsed.when, 'pending', Date.now())
    .run();
  return parsed;
}

// ---------- المستندات ----------

async function docSave(env, key, text) {
  const raw = await gemini(env, [DOC_PROMPT], text, 200, true);
  const j = parseLooseJson(raw);
  if (!j || j.ok === false) return 'معلش مفهمتش نوع المستند أو تاريخه. قولها كده: «البطاقة بتنتهي ٥/٢٠٢٧».';
  const m = String(j.date || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return 'معلش مفهمتش التاريخ. اكتبه كده: ٥/٢٠٢٧.';

  const exp = cairoToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 9, 0);
  const name = clip(String(j.name || 'مستند'), 40);

  await env.DB.prepare('INSERT INTO docs (owner, name, expires_at, created_at) VALUES (?1,?2,?3,?4)')
    .bind(key, name, exp, Date.now())
    .run();

  const made = [];
  for (const d of [30, 7, 1]) {
    const when = exp - d * 86400000;
    if (when <= Date.now()) continue;
    await env.DB.prepare('INSERT INTO reminders (owner, topic, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5)')
      .bind(key, `تجديد ${name} (باقي ${d} يوم)`, when, 'pending', Date.now())
      .run();
    made.push(d);
  }

  const label = made.length === 3 ? 'قبلها بشهر وأسبوع وقبلها بيوم' : made.length ? `قبلها بـ${made.join(' و')} يوم` : '';
  return `اتسجل ✅ ${name} بتنتهي ${fmtCairo(exp)}.${label ? `\nهفكرك ${label}.` : ''}`;
}

// ---------- متابعة كبار السن ----------

const ELDER_FOLLOWUP_MS = 3 * 60 * 60 * 1000;

function withinWindow(atHHMM, nowHHMM) {
  const toMin = (x) => {
    const m = String(x || '').match(/(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
  };
  const a = toMin(atHHMM);
  const b = toMin(nowHHMM);
  if (a < 0 || b < 0) return false;
  const diff = (b - a + 1440) % 1440;
  return diff >= 0 && diff < 5;
}

function nowHHMM() {
  const p = cairoParts(Date.now());
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

async function notifyOwner(env, ownerKey, text) {
  if (!ownerKey) return;
  try {
    const mem = await memGet(env, ownerKey);
    const open = mem.lastInboundAt && Date.now() - Number(mem.lastInboundAt) <= WA_WINDOW_MS;
    if (open) {
      await waSendText(env, ownerKey, text);
      return;
    }
    await env.DB.prepare('INSERT INTO reminders (owner, topic, due_at, status, created_at) VALUES (?1,?2,?3,?4,?5)')
      .bind(ownerKey, text, Date.now(), 'missed', Date.now())
      .run();
  } catch (err) {
    console.log('NOTIFY_OWNER_ERROR', String(err && err.message));
  }
}

async function markElderReply(env, phone) {
  if (!env.DB) return;
  try {
    const e = await env.DB.prepare('SELECT id FROM elders WHERE phone = ?1 AND active = 1').bind(phone).first();
    if (!e) return;
    const today = cairoDay(Date.now());
    await env.DB.prepare('UPDATE elder_days SET replied_at = ?3 WHERE elder_id = ?1 AND day = ?2 AND replied_at IS NULL')
      .bind(e.id, today, Date.now())
      .run();
  } catch (err) {
    console.log('ELDER_REPLY_ERROR', String(err && err.message));
  }
}

function waPhone(v) {
  let d = digits(v);
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.indexOf('0') === 0) d = '20' + d.slice(1);
  if (d.length === 10 && d.indexOf('1') === 0) d = '20' + d;
  return d;
}

function parseElderAdd(t) {
  let rest = t.replace(/^(ضيف|اضف|أضف|سجل)?\s*متابع[هة]\s+/, '');
  const phone = (rest.match(/\d{10,15}/) || [])[0] || '';
  rest = rest.replace(/\d{10,15}/, ' ');

  const tm = rest.match(/(?:الساعه|الساعة)\s*(\d{1,2})(?::(\d{2}))?\s*(ص|م|صباحا|مساء|الصبح|بالليل)?/);
  let hour = 10;
  let minute = 0;
  if (tm) {
    hour = Number(tm[1]);
    minute = tm[2] ? Number(tm[2]) : 0;
    const mer = tm[3] || '';
    if (/(م|مساء|بالليل)/.test(mer) && hour < 12) hour += 12;
    if (/(ص|صباحا|الصبح)/.test(mer) && hour === 12) hour = 0;
  }
  rest = rest.replace(/(?:الساعه|الساعة)\s*\d{1,2}(?::\d{2})?\s*(ص|م|صباحا|مساء|الصبح|بالليل)?/, ' ');

  const name = rest.replace(/^ل/, '').replace(/\s+/g, ' ').trim() || 'شخص';
  return { phone, name, at: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
}

async function elderAdd(env, owner, text) {
  const t = norm(text);
  const parsed = parseElderAdd(t);
  const phone = waPhone(parsed.phone);
  const name = parsed.name;
  const at = parsed.at;
  if (!phone) return 'محتاج رقم الشخص. اكتبها كده: «ضيف متابعة لبابا 01012345678 الساعة ١٠ الصبح».';
  if (phone === digits(owner)) return 'دا رقمك انت. ابعت رقم الشخص اللي عايز تطمن عليه.';

  await env.DB.prepare('INSERT INTO elders (owner, phone, name, at_hhmm, active, created_at) VALUES (?1,?2,?3,?4,?5,?6)')
    .bind(owner, phone, clip(name, 30), at, 1, Date.now())
    .run();

  const allowed = parseList(env.ALLOWED_NUMBERS).has(phone) || (await isAllowed(env, phone, env.ALLOWED_NUMBERS));

  return (
    `اتضافت ✅ هبعت لـ${name} كل يوم الساعة ${at.replace(':', ':')} بتوقيت القاهرة.\n\n` +
    `لازم حاجتين عشان الرسالة توصل:\n` +
    `1) رقمه (${phone}) يكون مضاف في ALLOWED_NUMBERS في إعدادات الوركر.\n` +
    `2) هو يبعت للبوت رسالة واحدة الأول، عشان واتساب يسمح للبوت يبعتله.\n\n` +
    `ولو مردش بعد ٣ ساعات من الرسالة، هقولك.\n` +
    (allowed ? '' : `\n⚠️ الرقم دا مش في ALLOWED_NUMBERS دلوقتي، ضيفه.`)
  );
}

async function elderList(env, owner) {
  const res = await env.DB.prepare('SELECT name, phone, at_hhmm FROM elders WHERE owner = ?1 AND active = 1 ORDER BY id').bind(owner).all();
  const rows = (res && res.results) || [];
  if (!rows.length) return 'مفيش متابعات مسجلة. ضيف بـ«ضيف متابعة لبابا 01012345678 الساعة ١٠ الصبح».';
  return '👨‍👩‍👧 المتابعات:\n' + rows.map((r, i) => `${i + 1}. ${r.name} — ${r.phone} — كل يوم ${r.at_hhmm}`).join('\n');
}

async function elderRemove(env, owner, text) {
  const t = norm(text);
  const rest = t.replace(/^(شيل|امسح|احذف)\s+متابع[هة]\s+/, '').trim();
  if (!rest) return 'قولي شيل متابعة مين.';
  const res = await env.DB.prepare('SELECT id, name, phone FROM elders WHERE owner = ?1 AND active = 1').bind(owner).all();
  const rows = (res && res.results) || [];
  const digitsOnly = rest.replace(/\D/g, '');
  const hit = rows.filter((r) => (digitsOnly && String(r.phone).includes(digitsOnly)) || norm(r.name).includes(rest));
  if (!hit.length) return `مش لاقي متابعة باسم «${rest}».`;
  for (const r of hit) {
    await env.DB.prepare('UPDATE elders SET active = 0 WHERE id = ?1 AND owner = ?2').bind(r.id, owner).run();
  }
  return `تم ✅ وقفت متابعة: ${hit.map((r) => r.name).join('، ')}.`;
}

async function elderTick(env) {
  if (!env.DB) return;
  const now = Date.now();
  const hhmm = nowHHMM();
  const today = cairoDay(now);

  let elders = [];
  try {
    const res = await env.DB.prepare('SELECT id, owner, phone, name, at_hhmm FROM elders WHERE active = 1').all();
    elders = (res && res.results) || [];
  } catch (err) {
    console.log('ELDER_QUERY_ERROR', String(err && err.message));
    return;
  }

  for (const e of elders) {
    if (!withinWindow(e.at_hhmm, hhmm)) continue;

    let already = null;
    try {
      already = await env.DB.prepare('SELECT id FROM elder_days WHERE elder_id = ?1 AND day = ?2').bind(e.id, today).first();
    } catch (err) {
      console.log('ELDER_DAY_ERROR', String(err && err.message));
    }
    if (already) continue;

    const mem = await memGet(env, String(e.phone));
    const open = mem.lastInboundAt && now - Number(mem.lastInboundAt) <= WA_WINDOW_MS;

    if (!open) {
      await env.DB.prepare('INSERT INTO elder_days (elder_id, day, sent_at, replied_at, reported_at, status) VALUES (?1,?2,?3,?4,?5,?6)')
        .bind(e.id, today, null, null, null, 'window_closed')
        .run();
      await notifyOwner(
        env,
        String(e.owner),
        `⚠️ رسالة المتابعة لـ${e.name} النهاردة ما اتبعتتش، لأنه مكلّمش البوت في آخر ٢٤ ساعة (شرط واتساب). خليه يبعت للبوت أي رسالة، وأنا أكمل بكرة عادي.`
      );
      continue;
    }

    await waSendText(env, String(e.phone), `صباح الخير يا ${e.name} ☀️\nعامل ايه النهاردة؟ لو محتاج أي حاجة ابعتلي وأنا موجود.`);
    await env.DB.prepare('INSERT INTO elder_days (elder_id, day, sent_at, replied_at, reported_at, status) VALUES (?1,?2,?3,?4,?5,?6)')
      .bind(e.id, today, now, null, null, 'sent')
      .run();
  }

  let due = [];
  try {
    const res = await env.DB
      .prepare(
        "SELECT d.id, d.sent_at, e.name, e.owner FROM elder_days d JOIN elders e ON e.id = d.elder_id WHERE d.status = 'sent' AND d.replied_at IS NULL AND d.reported_at IS NULL AND d.sent_at <= ?1"
      )
      .bind(now - ELDER_FOLLOWUP_MS)
      .all();
    due = (res && res.results) || [];
  } catch (err) {
    console.log('ELDER_DUE_ERROR', String(err && err.message));
  }

  for (const r of due) {
    await notifyOwner(env, String(r.owner), `🔔 ${r.name} مجاوبش على رسالة المتابعة بتاعة ${fmtCairo(Number(r.sent_at))}.`);
    await env.DB.prepare('UPDATE elder_days SET reported_at = ?2 WHERE id = ?1').bind(r.id, now).run();
  }
}

// ---------- النوايا ----------

async function handleIntent(env, key, text) {
  if (!env.DB) return { handled: false };
  const t = norm(text);

  // متابعة كبار السن
  if (/(شيل|امسح|احذف)\s+متابع[هة]/.test(t)) return { handled: true, reply: await elderRemove(env, key, text) };
  if (/(المتابعات|مين في المتابعه|مين في المتابعة)/.test(t)) return { handled: true, reply: await elderList(env, key) };
  if (/(ضيف|اضف|أضف|سجل)?\s*متابع[هة]\s+\S/.test(t)) return { handled: true, reply: await elderAdd(env, key, text) };

  // قاعدة من تصحيحه
  if (/^لا[،,]?\s*(انا|أنا)\s+(بحب|بكره)|متقوليش|متقولليش|بلاش تقولي|متبعتليش|متعملهاش|متعملش/.test(t)) {
    const mem = await memGet(env, key);
    mem.prefs = Array.isArray(mem.prefs) ? mem.prefs : [];
    const rule = clip(String(text).trim(), 140);
    if (!mem.prefs.includes(rule)) mem.prefs.push(rule);
    mem.prefs = mem.prefs.slice(-10);
    await memSet(env, key, mem);
    return { handled: true, reply: 'تمام ✅ سجلتها كقاعدة عندي، وهبقى أراعيها من هنا ورايح.' };
  }

  // إعدادات الشخص
  const st = detectStyle(t);
  if (st) {
    const mem = await memGet(env, key);
    if (st.op === 'show') return { handled: true, reply: styleShow(mem) };
    if (st.op === 'reset') {
      mem.style = {};
      await memSet(env, key, mem);
      return { handled: true, reply: 'تم ✅ رجعت زي الأول. النبرة والطول عاديين من غير أي تخصيص.' };
    }
    styleSet(mem, st.key, st.value);
    await memSet(env, key, mem);
    const labels = { len: 'طول الرد', humor: 'الهزار', formal: 'الأسلوب', call: 'الاسم' };
    const val = st.key === 'call' ? st.value : STYLE_LABELS[st.key][st.value];
    return { handled: true, reply: `تمام ✅ ${labels[st.key]}: ${val}` };
  }

  // مستندات بتنتهي
  if (/(بطاق|رخص|جواز|باسبور|تامين|تأمين|شهاده|شهادة|اقامه|إقامة)/.test(t) && /(تنتهي|بتنتهي|ينتهي|بينتهي|صلاحيه|صلاحية|تجديد|تنتهى)/.test(t)) {
    return { handled: true, reply: await docSave(env, key, text) };
  }

  // كلمة أو لغز بين العيلة
  if (/كلم[هة]\s+.*معناها/.test(t)) {
    const mem = await memGet(env, key);
    learnWords(mem, text);
    await memSet(env, key, mem);
    const last = (mem.words || [])[mem.words.length - 1];
    return { handled: true, reply: last ? `تمام ✅ حفظت: «${last.w}» = ${last.m}\nهستخدمها في الكلام عادي.` : 'معلش مفهمتش الكلمة.' };
  }

  // اسم الطفل
  if (/(ابني|ابنى|بنتي|ابنتي)\s+(اسمه|اسمها|اسمة)\s+\S/.test(t)) {
    const mem = await memGet(env, key);
    learnChild(mem, text);
    await memSet(env, key, mem);
    return { handled: true, reply: `تمام ✅ حفظت اسم ${mem.child}. هستخدمه في الحكايات.` };
  }

  // محفوظات
  const ask = t.match(/^(هات|وريني|عرض)\s+(?:لي\s+)?(.+)$/);
  if (ask && !/^(المحفوظات|الملاحظات)$/.test(ask[2].trim())) {
    const found = await notesSearch(env, key, ask[2]);
    if (found) return { handled: true, reply: found };
  }
  if (/(المحفوظات|الملاحظات|اللي حفظته|اللي حفظتها|حاجات حفظتها)/.test(t)) {
    return { handled: true, reply: await notesList(env, key) };
  }
  if (/^(احفظ|سجل)\s+\S/.test(t)) {
    const body = String(text).replace(/^(احفظ|سجل)\s+/i, '').trim();
    return { handled: true, reply: await notesSave(env, key, body, body) };
  }

  // فواتير بالنص
  if (/^فاتور[هة]\s+\S/.test(t)) {
    const amount = parseAmount(t);
    if (!amount) return { handled: true, reply: 'معلش مفهمتش المبلغ. اكتبها كده: «فاتورة النت ٥٠٠ جنيه بكرة».' };
    const vendor = t.replace(/^فاتور[هة]\s+/, '').replace(/[\d.,].*$/, '').trim() || 'فاتورة';
    const parsed = await parseReminderTime(env, text);
    const dueAt = parsed && parsed.when > Date.now() && parsed.when - Date.now() < 400 * 86400000 ? parsed.when : null;
    return { handled: true, reply: await billSave(env, key, vendor, amount, dueAt) };
  }

  // تقسيم الحساب
  if (/(مين مديون|مين عليه|الحساب بينا|مين ليه عند مين|الحساب كام)/.test(t)) {
    return { handled: true, reply: await splitReport(env, key) };
  }
  if (/^(دفعت|حاسبنا|حاسب)\s+/.test(t) && /(انا و|مع |بينا|بالقسمه|نقسم|حساب)/.test(t)) {
    return { handled: true, reply: await splitAdd(env, key, text) };
  }

  if (RX.reminder.test(t)) return { handled: true, reply: await addReminder(env, key, text) };
  if (RX.expenseReport.test(t)) return { handled: true, reply: await expenseReport(env, key) };
  if (RX.expenseAdd.test(t)) return { handled: true, reply: await expenseAdd(env, key, text) };
  if (RX.listShow.test(t)) return { handled: true, reply: await listShow(env, key, false) };
  if (RX.listRemove.test(t)) return { handled: true, reply: await listRemove(env, key, text) };
  if (RX.listAdd.test(t)) return { handled: true, reply: await listAdd(env, key, text) };

  return { handled: false };
}

function isRecipeAsk(t) {
  return /(عندي|عندنا)/.test(t) && /(اعمل|اطبخ|وصفه|وصفات|اكله|فطار|عشا)/.test(t);
}

function storyPrompt(mem, text) {
  const t = norm(text || '');
  const m = /قصه|حكايه/.test(t) ? t.match(/\sل([^\s]{2,20})\s*$/) : null;
  const name = (m && m[1]) || (mem && mem.child) || '';
  const motifs = ['قطه صغيره', 'نجمه في السما', 'عربيه ورق', 'عصفوره', 'القمر', 'سحابه', 'ساعه قديمه', 'حصان خشب'];
  const motif = motifs[Math.floor(Math.random() * motifs.length)];
  return `احكي قصة قبل النوم قصيرة (٥ لـ٧ جمل) بالمصري${name ? `، بطلها اسمه ${name}` : ''}. خليها جديدة ومختلفة كل مرة، وفيها ${motif}، ونهايتها لطيفة من غير أي رعب. اكتب القصة بس من غير مقدمات.`;
}

function extraPrompts(text, mem) {
  const t = norm(text || '');
  const out = [];
  if (isRecipeAsk(t)) out.push(RECIPE_PROMPT);
  // قاعدة الدوا: أي كلام عن دوا بيروح للبرومبت الطبي الآمن، مش للمخ العادي
  if (/(دوا|دواء|حبوب|كبسول|مرهم|شراب|قطره|لبوس|جرعه|جرعة|مضاد حيوي|مضاد حيوى)/.test(t)) {
    out.push(MEDICINE_PROMPT);
  }
  // نتايج تحاليل: شرح المصطلحات بس، ومن غير أي حكم على القيمة
  if (/(تحليل|تحاليل)/.test(t) && /(نتيجه|نتيجة|دم|بول|معمل|مختبر|قيمه|قيمة|كرياتينين|هيموجلوبين|سكر|كوليسترول)/.test(t)) {
    out.push(MEDICINE_PROMPT);
  }
  if (/(رساله|رسالة)\s*(رسميه|رسمية)|ايميل رسمي|صيغه رسميه|خطاب رسمي/.test(t)) out.push(FORMAL_PROMPT);
  if (/احكيلي قصه|قصه قبل النوم|حكايه قبل النوم/.test(t)) out.push(storyPrompt(mem, text));
  if (/(خروجه|خروج|نروح فين|فين نروح|نطلع فين|نفسح)/.test(t)) out.push(OUTING_PROMPT);
  if (/(اكتبلي|اكتب لي|اكتب لى|جهزلي|صيغلي)\s+(تلات|٣|ثلاث|تلاته)?\s*(رد|ردود)/.test(t)) out.push(DRAFT_PROMPT);
  if (/(قارن|قارنلي|مقارنه|مقارنة)/.test(t)) out.push(COMPARE_PROMPT);
  if (/(خطط|خطه|خطة|رتبلي|نظملي)/.test(t)) out.push(PLAN_PROMPT);
  return out;
}

function learnWords(mem, text) {
  const m = String(text || '').match(/كلم[هة]\s+(?:السر\s+)?(?:بينا|بيننا)?\s*([^\s]{2,20})\s+معناها\s+(.{2,80})/);
  if (!m) return mem;
  mem.words = Array.isArray(mem.words) ? mem.words : [];
  const w = m[1].trim();
  if (!mem.words.some((x) => x.w === w)) mem.words.push({ w, m: m[2].trim() });
  mem.words = mem.words.slice(-10);
  return mem;
}

function learnChild(mem, text) {
  const m = String(text || '').match(/(?:ابني|ابنى|بنتي|ابنتي)\s+(?:اسمه|اسمها|اسمة)\s+([^\s،.]{2,20})/);
  if (m) mem.child = m[1].trim();
  return mem;
}

// ---------- جيميني ----------

function geminiContents(opts) {
  const out = [];
  const history = Array.isArray(opts.history) ? opts.history : [];
  for (const h of history) {
    const t = clip(String((h && h.text) || '').replace(/\s+/g, ' ').trim(), 400);
    if (!t) continue;
    out.push({ role: h.role === 'a' ? 'model' : 'user', parts: [{ text: t }] });
  }
  out.push({ role: 'user', parts: opts.parts });
  return out;
}

async function geminiParts(env, opts) {
  if (!env.GEMINI_API_KEY) {
    console.log('GEMINI_KEY_MISSING');
    return null;
  }

  const system = (opts.system || []).filter(Boolean).map((t) => ({ text: t }));
  const generationConfig = opts.jsonMode
    ? { maxOutputTokens: opts.maxTokens || 800, responseMimeType: 'application/json' }
    : { maxOutputTokens: opts.maxTokens || 800 };

  let lastError = '';

  for (const model of modelList(env)) {
    try {
      const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          system_instruction: { parts: system },
          contents: geminiContents(opts),
          generationConfig,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        lastError = `${model} ${res.status} ${clip(data && data.error && data.error.message, 200)}`;
        console.log('GEMINI_FAILED', lastError);
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }

      const parts =
        (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const answer = parts
        .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim();

      if (answer) return answer;

      lastError = `${model} empty`;
      console.log('GEMINI_EMPTY', model);
    } catch (err) {
      lastError = `${model} ${String(err && err.message)}`;
      console.log('GEMINI_ERROR', lastError);
    }
  }

  console.log('GEMINI_ALL_FAILED', lastError);
  return null;
}

function gemini(env, systemParts, userText, maxTokens, jsonMode) {
  return geminiParts(env, { system: systemParts, parts: [{ text: userText }], maxTokens, jsonMode });
}

async function extractMemory(env, text) {
  const t = String(text || '');
  if (t.length < 8) return null;
  const worth = /(اسم[يى]|بحب|بكره|بحبش|مستو[اي]|مستوايا|أنا من|انا من|بشتغل|طالب|سني|بتعلم|مهم|دايمًا|دايما|عمري|عايز أتعلم|عايز اتعلم|هدفي|هدفى|بخطط|عندي|ساكن|بدرس|شغال|اتولدت|بعيد|بنسى|بنسي)/.test(t);
  if (!worth && t.length < 60) return null;
  const raw = await gemini(env, [EXTRACT_PROMPT], t, 400, true);
  return parseLooseJson(raw);
}

// ---------- الصوت: تفريغ ----------

async function downloadWaMedia(env, mediaId, maxBytes) {
  const infoRes = await fetch(`${GRAPH}/${mediaId}`, {
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
  });
  if (!infoRes.ok) {
    console.log('WA_MEDIA_INFO_FAILED', infoRes.status, clip(await infoRes.text().catch(() => ''), 300));
    return null;
  }
  const info = await infoRes.json();
  if (!info || !info.url) return null;
  const cap = maxBytes || MAX_AUDIO_BYTES;
  if (info.file_size && Number(info.file_size) > cap) {
    console.log('WA_MEDIA_TOO_BIG', info.file_size);
    return null;
  }

  const binRes = await fetch(info.url, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
  if (!binRes.ok) {
    console.log('WA_MEDIA_DOWNLOAD_FAILED', binRes.status);
    return null;
  }
  const buffer = await binRes.arrayBuffer();
  if (!buffer || buffer.byteLength > cap) {
    console.log('WA_MEDIA_BIG', buffer && buffer.byteLength);
    return null;
  }
  const mime = String(info.mime_type || 'audio/ogg').split(';')[0].trim();
  return { buffer, mime };
}

async function transcribeAudio(env, media) {
  const b64 = toBase64(media.buffer);
  const text = await geminiParts(env, {
    system: [STT_PROMPT],
    parts: [{ inline_data: { mime_type: media.mime, data: b64 } }, { text: 'فرّغ الرسالة دي.' }],
    maxTokens: 500,
  });
  return text ? text.trim() : null;
}

// ---------- الصوت: توليد (Gemini TTS) ----------

function findAudioChunk(node) {
  if (!node || typeof node !== 'object') return null;
  if (typeof node.data === 'string' && typeof node.mime_type === 'string' && node.mime_type.indexOf('audio/') === 0) {
    return node;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findAudioChunk(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const key of Object.keys(node)) {
    const hit = findAudioChunk(node[key]);
    if (hit) return hit;
  }
  return null;
}

async function ttsAudio(env, text) {
  if (!env.GEMINI_API_KEY) return null;
  const spoken = clip(String(text || '').replace(/[*_`#>]/g, ' ').replace(/\s+/g, ' ').trim(), MAX_TTS_CHARS);
  if (!spoken) return null;

  for (const model of ttsModelList(env)) {
    try {
      const res = await fetch(INTERACTIONS, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          model,
          input: [
            {
              type: 'user_input',
              content: [{ type: 'text', text: spoken, annotations: [{ type: 'speech_metadata', style: 'warm and friendly' }] }],
            },
          ],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: TTS_VOICE }] },
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        console.log('TTS_FAILED', model, res.status, clip(data && data.error && data.error.message, 200));
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }
      const chunk = findAudioChunk(data);
      if (chunk && chunk.data) return { b64: chunk.data, mime: chunk.mime_type };
      console.log('TTS_NO_AUDIO', model);
    } catch (err) {
      console.log('TTS_ERROR', model, String(err && err.message));
    }
  }
  return null;
}

async function waUploadAudio(env, b64, mime, filename) {
  try {
    const bytes = fromBase64(b64);
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mime);
    form.append('file', new Blob([bytes], { type: mime }), filename);
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/media`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      body: form,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.id) {
      console.log('WA_UPLOAD_FAILED', res.status, clip(JSON.stringify(data), 300));
      return null;
    }
    return data.id;
  } catch (err) {
    console.log('WA_UPLOAD_ERROR', String(err && err.message));
    return null;
  }
}

async function waSendAudio(env, to, audio) {
  const mediaId = await waUploadAudio(env, audio.b64, audio.mime || 'audio/wav', 'pharon.wav');
  if (!mediaId) return false;
  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'document',
        document: { id: mediaId, filename: 'pharon.wav', caption: '🎧 نسخة صوتية' },
      }),
    });
    if (!res.ok) {
      console.log('WA_AUDIO_SEND_FAILED', res.status, clip(await res.text().catch(() => ''), 300));
      return false;
    }
    return true;
  } catch (err) {
    console.log('WA_AUDIO_SEND_ERROR', String(err && err.message));
    return false;
  }
}

async function tgSendAudio(env, chatId, audio) {
  if (!env.TELEGRAM_TOKEN) return false;
  try {
    const bytes = fromBase64(audio.b64);
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('audio', new Blob([bytes], { type: audio.mime || 'audio/wav' }), 'pharon.wav');
    const res = await fetch(`${TG_API}/bot${env.TELEGRAM_TOKEN}/sendAudio`, { method: 'POST', body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data && data.ok === false)) {
      console.log('TG_AUDIO_FAILED', res.status, clip(JSON.stringify(data), 300));
      return false;
    }
    return true;
  } catch (err) {
    console.log('TG_AUDIO_ERROR', String(err && err.message));
    return false;
  }
}

// ---------- تحويل الصوت: CloudConvert (خطة مجانية) ----------

const CC_SYNC = 'https://sync.api.cloudconvert.com/v2/jobs';
const CC_DAILY_CAP = 9; // سايبين واحدة احتياطي من الـ١٠

async function ccReserve(env) {
  if (!env.DB || !env.CLOUDCONVERT_API_KEY) return false;
  const day = cairoDay(Date.now());
  try {
    await env.DB
      .prepare('INSERT INTO usage (day, n) VALUES (?1, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1')
      .bind(day)
      .run();
    const row = await env.DB.prepare('SELECT n FROM usage WHERE day = ?1').bind(day).first();
    const n = Number((row && row.n) || 0);
    if (n > CC_DAILY_CAP) {
      await env.DB.prepare('UPDATE usage SET n = n - 1 WHERE day = ?1').bind(day).run();
      return false;
    }
    return true;
  } catch (err) {
    console.log('CC_RESERVE_ERROR', String(err && err.message));
    return false;
  }
}

function ccExportFile(job) {
  const tasks = (job && job.tasks) || [];
  for (const t of tasks) {
    const files = t && t.result && t.result.files;
    if (Array.isArray(files) && files.length && files[0] && files[0].url) return files[0];
  }
  return null;
}

async function ccWavToMp3(env, wavB64) {
  if (!env.CLOUDCONVERT_API_KEY) return null;
  try {
    const res = await fetch(CC_SYNC, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.CLOUDCONVERT_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        tasks: {
          'import-it': { operation: 'import/base64', file: wavB64, filename: 'pharon.wav' },
          'convert-it': {
            operation: 'convert',
            input: 'import-it',
            input_format: 'wav',
            output_format: 'mp3',
            engine: 'ffmpeg',
          },
          'export-it': { operation: 'export/url', input: 'convert-it' },
        },
      }),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      console.log('CC_FAILED', res.status, clip(JSON.stringify(data && data.message), 300));
      return null;
    }

    const job = data && data.data;
    if (!job || job.status !== 'finished') {
      console.log('CC_NOT_FINISHED', job && job.status);
      return null;
    }

    const file = ccExportFile(job);
    if (!file) {
      console.log('CC_NO_FILE');
      return null;
    }

    const bin = await fetch(file.url);
    if (!bin.ok) {
      console.log('CC_DOWNLOAD_FAILED', bin.status);
      return null;
    }
    return toBase64(await bin.arrayBuffer());
  } catch (err) {
    console.log('CC_ERROR', String(err && err.message));
    return null;
  }
}

async function waSendAudioMp3(env, to, mp3B64) {
  const mediaId = await waUploadAudio(env, mp3B64, 'audio/mpeg', 'pharon.mp3');
  if (!mediaId) return false;
  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'audio',
        audio: { id: mediaId },
      }),
    });
    if (!res.ok) {
      console.log('WA_MP3_SEND_FAILED', res.status, clip(await res.text().catch(() => ''), 300));
      return false;
    }
    return true;
  } catch (err) {
    console.log('WA_MP3_SEND_ERROR', String(err && err.message));
    return false;
  }
}

// ---------- واتساب ----------

async function waSendText(env, to, body) {
  const text = clip(body, MAX_OUTPUT_CHARS);
  if (!text) return;
  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body: text },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.log('WHATSAPP_SEND_FAILED', res.status, clip(detail, 400));
      // نسجّل الفشل عشان /bridge/preflight يقول السبب بدل التخمين
      if (env.DB && (res.status === 401 || res.status === 403 || detail.indexOf('"code":190') >= 0)) {
        try {
          await bridgeEnsure(env);
          await bridgeMetaSet(env, 'wa_fail', JSON.stringify({ ts: Date.now(), status: res.status, detail: clip(detail, 200) }));
        } catch (err) {
          console.log('WA_FAIL_RECORD_ERROR', String(err && err.message));
        }
      }
    }
  } catch (err) {
    console.log('WHATSAPP_SEND_ERROR', String(err && err.message));
  }
}

async function waSendButtons(env, to, body) {
  const text = clip(body, MAX_OUTPUT_CHARS);
  if (!text) return;

  if (text.length > MAX_BUTTON_BODY) {
    await waSendText(env, to, text);
    return;
  }

  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text },
          action: {
            buttons: BUTTONS.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })),
          },
        },
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.log('WHATSAPP_BUTTONS_FAILED', res.status, clip(detail, 400));
      await waSendText(env, to, text);
    }
  } catch (err) {
    console.log('WHATSAPP_BUTTONS_ERROR', String(err && err.message));
    await waSendText(env, to, text);
  }
}

// ---------- اختيارات (list) ----------

function extractChoices(reply) {
  const s = String(reply || '');
  if (!CHOICE_HINT.test(s)) return [];
  const items = [];
  for (const raw of s.split('\n')) {
    const m = raw.match(/^\s*(?:\d{1,2}[.)\-]|[٠-٩]{1,2}[.)])\s+(.{2,120})$/);
    if (m) items.push(m[1].replace(/\s+/g, ' ').trim());
  }
  const uniq = [];
  for (const it of items) if (it && !uniq.includes(it)) uniq.push(it);
  return uniq.length >= 2 && uniq.length <= 10 ? uniq : [];
}

async function waSendList(env, to, body, choices) {
  const text = clip(body, MAX_OUTPUT_CHARS);
  if (!text) return;

  const seen = new Set();
  const rows = [];
  choices.slice(0, 10).forEach((c, i) => {
    const title = clip(c, 24);
    if (seen.has(title)) return;
    seen.add(title);
    rows.push({ id: 'opt' + i, title });
  });

  if (rows.length < 2) {
    await waSendButtons(env, to, text);
    return;
  }

  const longBody = text.length > 1024;
  const bodyText = longBody ? 'اختار من اللي تحت 👇' : text;
  if (longBody) await waSendText(env, to, text);

  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: bodyText },
          action: {
            button: 'اختار',
            sections: [{ title: 'الاختيارات', rows }],
          },
        },
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.log('WHATSAPP_LIST_FAILED', res.status, clip(detail, 400));
      if (!longBody) await waSendText(env, to, text);
    }
  } catch (err) {
    console.log('WHATSAPP_LIST_ERROR', String(err && err.message));
    if (!longBody) await waSendText(env, to, text);
  }
}

// ---------- تليجرام ----------

async function tgCall(env, method, payload) {
  if (!env.TELEGRAM_TOKEN) return null;
  try {
    const res = await fetch(`${TG_API}/bot${env.TELEGRAM_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data && data.ok === false)) {
      console.log('TELEGRAM_FAILED', method, res.status, clip(JSON.stringify(data), 300));
    }
    return data;
  } catch (err) {
    console.log('TELEGRAM_ERROR', method, String(err && err.message));
    return null;
  }
}

async function tgSend(env, chatId, body, withButtons, choices) {
  const text = clip(body, 4000);
  if (!text) return;
  const payload = { chat_id: chatId, text, disable_web_page_preview: true };

  if (Array.isArray(choices) && choices.length) {
    payload.reply_markup = {
      inline_keyboard: choices.map((c, i) => [{ text: clip(c, 40), callback_data: 'opt' + i }]),
    };
  } else if (withButtons) {
    payload.reply_markup = {
      inline_keyboard: [BUTTONS.map((b) => ({ text: b.title, callback_data: b.id }))],
    };
  }

  await tgCall(env, 'sendMessage', payload);
}

// ---------- البوابة ----------

async function isAllowed(env, key, listString) {
  if (parseList(listString).has(key)) return true;
  const kv = kvStore(env);
  if (kv) {
    try {
      return !!(await kv.get('u:' + key));
    } catch (err) {
      console.log('KV_READ_ERROR', String(err && err.message));
    }
  }
  return false;
}

async function activate(env, key) {
  const kv = kvStore(env);
  if (!kv) return false;
  try {
    await kv.put('u:' + key, '1');
    return true;
  } catch (err) {
    console.log('KV_WRITE_ERROR', String(err && err.message));
    return false;
  }
}

async function seenBefore(env, id) {
  const kv = env.ALLOWED || env.MEMORY || null;
  if (!kv || !id) return false;
  try {
    const hit = await kv.get('m:' + id);
    if (hit) return true;
    await kv.put('m:' + id, '1', { expirationTtl: 600 });
    return false;
  } catch (err) {
    console.log('KV_DEDUPE_ERROR', String(err && err.message));
    return false;
  }
}

function isWipeCommand(text) {
  const t = String(text || '').trim().toLowerCase();
  return WIPE_COMMANDS.some((c) => t === c.toLowerCase());
}

// ---------- رد واحد مشترك (واتساب أو تليجرام) ----------

async function answer(env, opts) {
  const { channel, to, text, memKey, isButton, transcript, summary, parts, memoryText } = opts;

  if (isWipeCommand(text)) {
    await memDelete(env, memKey);
    const msg = 'تم ✅ مسحت كل حاجة عنك. مش فاكر منك حاجة دلوقتي.';
    if (channel === 'wa') await waSendText(env, to, msg);
    else await tgSend(env, to, msg, false);
    return;
  }

  // تذكيرات كانت مستحقة والنافذة كانت مقفولة
  const missed = await takeMissed(env, memKey);
  const missedNote = missed.length
    ? `⏰ كان عندك تذكير: ${missed.map((r) => `«${r.topic}» كان معاده ${fmtCairo(Number(r.due_at))}`).join(' | ')}\n\n`
    : '';

  const send = async (body) => {
    const full = missedNote + body;
    if (channel === 'wa') await waSendText(env, to, full);
    else await tgSend(env, to, full, false);
  };

  // «انت فاكر ايه عني» — إجابة مباشرة من المخزن، من غير موديل
  if (text && /(فاكر|افتكر|متذكر|بتعرف|عندك).{0,18}(عني|عليّا|عليا)|ايه اللي فاكره|إيه اللي فاكره/.test(text)) {
    const memNow = await memGet(env, memKey);
    const facts = await factList(env, memKey, 40);
    const out = [];
    if (memNow.name) out.push(`- اسمك: ${memNow.name}`);
    if (memNow.level) out.push(`- مستواك في الألماني: ${memNow.level}`);
    if (memNow.goal) out.push(`- هدفك: ${memNow.goal}`);
    if (memNow.likes && memNow.likes.length) out.push(`- بتحب: ${memNow.likes.join('، ')}`);
    if (memNow.prefs && memNow.prefs.length) out.push(`- قواعد طلتها مني: ${memNow.prefs.join(' | ')}`);
    if (memNow.child) out.push(`- اسم الطفل: ${memNow.child}`);
    if (memNow.summary) out.push(`- ملخص كلامنا القديم: ${memNow.summary}`);
    if (facts.length) out.push('- حقائق قلتها بنفسك:\n' + facts.slice(0, 25).map((f) => `• ${f.fact}`).join('\n'));
    const body = out.length
      ? `اللي فاكره عنك:\n${out.join('\n')}\n\nلو في حاجة ناقصة أو غلط، قولها وأنا هصححها.`
      : 'لسه مفيش حاجة محفوظة عنك. قولّي عن نفسك وأنا هفتكرها.';
    await send(body);
    const mq = await memGet(env, memKey);
    const sq = pushRecent(mq, text);
    sq.lastInboundAt = Date.now();
    await memSet(env, memKey, sq);
    return;
  }

  // نيّة واضحة (لستة / مصاريف / تذكير)
  if (text && !isButton) {
    const intent = await handleIntent(env, memKey, text);
    if (intent.handled) {
      await send(intent.reply);
      const m0 = await memGet(env, memKey);
      const s0 = pushRecent(m0, text);
      s0.lastInboundAt = Date.now();
      await memSet(env, memKey, s0);
      return;
    }
  }

  const mem = await memGet(env, memKey);
  const rawText = String(text || '');
  if (/(اتكلم|كلمني|هاتها|يلا).{0,12}(بالألماني|بالالماني|بالماني|الماني)|بالألماني بس|عايز اتكلم الماني/.test(rawText)) {
    mem.german = true;
  } else if (/(ارجع|تكلم|كلمني|قول).{0,12}(عربي|بالمصري|مصري)/.test(rawText)) {
    mem.german = false;
  }
  try {
    const allFacts = await factList(env, memKey, FACT_READ_LIMIT);
    mem.factsPicked = pickFacts(allFacts, [text, memoryText, transcript].filter(Boolean).join(' '));
  } catch (err) {
    mem.factsPicked = [];
  }
  const block = memoryBlock(mem);
  const extras = Array.isArray(opts.systemExtras) && opts.systemExtras.length ? opts.systemExtras : extraPrompts(text, mem);

  let prompt = text || '';
  if (isButton && mem.lastAnswer && !block) {
    prompt = `${prompt}\n\nآخر رد قلته له كان:\n${mem.lastAnswer}`;
  }

  const system = [SYSTEM_PROMPT, block, styleBlock(mem), ...extras];

  const turns = Array.isArray(mem.turns) ? mem.turns.slice(-8) : [];
  const reply = parts
    ? await geminiParts(env, { system, parts, maxTokens: 900, history: turns })
    : await geminiParts(env, { system, parts: [{ text: prompt }], maxTokens: 800, history: turns });

  if (!reply) {
    await send('معلش، المخ مش راضي يرد دلوقتي. جرّب تاني بعد شوية 🙏');
    return;
  }

  let autoNote = '';
  if (text && !isButton) {
    const task = await autoTask(env, memKey, text);
    if (task) autoNote = `\n\n📌 خدت بالي: هفكرك بـ«${task.topic}» — ${fmtCairo(task.when)}`;
  }

  let shown = reply;
  if (summary) shown = `📝 الخلاصة في سطرين: ${summary}\n\n${reply}`;
  if (transcript) shown = `🎤 سمعتك: «${clip(transcript, 180)}»\n\n${shown}`;
  shown = missedNote + shown + autoNote;

  const choices = extractChoices(reply);

  if (channel === 'wa') {
    // الأزرار مش على كل رد: بس لما الرد نفسه بيعرض عليه يختار
    if (choices.length) await waSendList(env, to, shown, choices);
    else if (CHOICE_HINT.test(reply)) await waSendButtons(env, to, shown);
    else await waSendText(env, to, shown);
  } else {
    await tgSend(env, to, shown, true, choices);
  }

  // النسخة الصوتية (VOICE_OUT = off | document | mp3)
  const voiceMode = String(env.VOICE_OUT || 'off').toLowerCase();
  if (voiceMode !== 'off') {
    const audio = await ttsAudio(env, reply);
    if (audio) {
      if (channel === 'tg') {
        await tgSendAudio(env, to, audio);
      } else if (voiceMode === 'mp3') {
        let ok = false;
        if (await ccReserve(env)) {
          const mp3 = await ccWavToMp3(env, audio.b64);
          if (mp3) ok = await waSendAudioMp3(env, to, mp3);
        }
        if (!ok) {
          await waSendAudio(env, to, audio);
          await waSendText(env, to, '🎧 حصة الصوت النهاردة خلصت، فبعتلك الملف الصوتي زي ما هو.');
        }
      } else {
        await waSendAudio(env, to, audio);
      }
    }
  }

  const saved = pushRecent(mem, memoryText || text || '');
  // تاريخ المحادثة: آخر ٥ تبادلات، بتتبعت لجيميني كأدوار حقيقية
  const kept = Array.isArray(mem.turns) ? mem.turns.slice(-8) : [];
  const said = clip(String(memoryText || text || transcript || '').replace(/\s+/g, ' ').trim(), 300);
  if (said) kept.push({ role: 'u', text: said });
  kept.push({ role: 'a', text: clip(reply.replace(/\s+/g, ' ').trim(), 300) });
  saved.turns = kept.slice(-10);
  if (typeof mem.german === 'boolean') saved.german = mem.german;
  learnWords(saved, text || '');
  learnChild(saved, text || '');
  saved.lastAnswer = clip(reply.replace(/\s+/g, ' ').trim(), 900);
  saved.lastInboundAt = Date.now();
  saved.lastChoices = choices;
  await memSet(env, memKey, saved);

  const ext = await extractMemory(env, memoryText || text || '');
  if (ext) {
    const withExt = mergeExtraction(saved, ext);
    if (Array.isArray(ext.facts)) await factAdd(env, memKey, ext.facts);
    if (typeof ext.goal === 'string' && ext.goal.trim()) withExt.goal = clip(ext.goal.trim(), 140);
    await maybeSummarize(env, withExt);
    await memSet(env, memKey, withExt);
  } else {
    await maybeSummarize(env, saved);
    await memSet(env, memKey, saved);
  }
}

// ---------- واتساب: رسالة واحدة ----------

async function handleWhatsApp(env, msg) {
  const from = digits(msg && msg.from);
  if (!from) return;

  if (await seenBefore(env, msg && msg.id)) return;

  // أثر آخر رسالة وصلت — بيفرق بين «الويب هوك مش واصل» و«الإرسال فاشل»
  if (env.DB) {
    try {
      await bridgeEnsure(env);
      await bridgeMetaSet(env, 'last_inbound', String(Date.now()));
    } catch (err) {
      console.log('INBOUND_MARK_ERROR', String(err && err.message));
    }
  }

  let text = '';
  let isButton = false;
  let transcript = '';
  let kind = 'text';

  if (msg.type === 'text' && msg.text && typeof msg.text.body === 'string') {
    text = msg.text.body.trim();
  } else if (msg.type === 'interactive' && msg.interactive) {
    const it = msg.interactive;
    if (it.type === 'button_reply') {
      const found = BUTTONS.find((b) => b.id === (it.button_reply && it.button_reply.id));
      text = found ? found.ask : String((it.button_reply && it.button_reply.title) || '').trim();
      isButton = true;
    } else if (it.type === 'list_reply') {
      const raw = String((it.list_reply && it.list_reply.id) || '');
      const idx = Number(raw.replace(/[^0-9]/g, ''));
      const mem = await memGet(env, from);
      const picked = Array.isArray(mem.lastChoices) ? mem.lastChoices[idx] : '';
      text = picked || String((it.list_reply && it.list_reply.title) || '').trim();
      kind = 'choice';
    }
  } else if (msg.type === 'audio' && msg.audio && msg.audio.id) {
    kind = 'audio';
  } else if (msg.type === 'image' && msg.image && msg.image.id) {
    kind = 'image';
  } else if (msg.type === 'document' && msg.document && msg.document.id) {
    kind = 'document';
  }

  const allowed = await isAllowed(env, from, env.ALLOWED_NUMBERS);

  if (!allowed) {
    const code = String(env.ACCESS_CODE || '').trim();
    if (kind === 'text' && text && code && text === code) {
      const ok = await activate(env, from);
      await waSendText(
        env,
        from,
        ok
          ? 'تمام ✅ الكود صح، اتفتحتلك الصلاحية. ابعت سؤالك دلوقتي.'
          : 'الكود صح ✅ بس رقمك لازم يتضاف في لستة المسموحين عند صاحب البوت.'
      );
      return;
    }
    console.log('WA_UNKNOWN_NUMBER', from);
    await waSendText(env, from, 'أهلًا 👋 البوت دا خاص ومحتاج كود. لو معاك الكود ابعتهولي في رسالة لوحدها.');
    return;
  }

  await markElderReply(env, from);

  // رسالة صوتية
  if (kind === 'audio') {
    const media = await downloadWaMedia(env, msg.audio.id, MAX_AUDIO_BYTES);
    if (!media) {
      await waSendText(env, from, 'معلش، مقدرتش أسمع الرسالة دي 🙏 ابعتلها تاني أو اكتبها.');
      return;
    }
    transcript = await transcribeAudio(env, media);
    if (!transcript || /مفيش كلام واضح/.test(transcript)) {
      await waSendText(env, from, 'الصوت مش واضح عندي 🙏 جرّب تسجلها تاني في مكان أهدى.');
      return;
    }
    let summary = '';
    if (transcript.length > 400) {
      summary = (await gemini(env, [SUMMARY_PROMPT], clip(transcript, 4000), 220)) || '';
    }
    const spoken = clip(transcript, MAX_INPUT_CHARS);
    if (await videoHandle(env, from, spoken)) return;
    await answer(env, { channel: 'wa', to: from, text: spoken, memKey: from, isButton: false, transcript, summary });
    return;
  }

  // صورة
  if (kind === 'image') {
    const media = await downloadWaMedia(env, msg.image.id, MAX_IMAGE_BYTES);
    if (!media) {
      await waSendText(env, from, 'معلش، مقدرتش أفتح الصورة دي 🙏 ابعتلها تاني.');
      return;
    }
    const caption = String((msg.image && msg.image.caption) || '').trim();
    const capN = norm(caption);

    // فاتورة؟
    if (/فاتور/.test(capN) && env.DB) {
      const bill = await billFromImage(env, media);
      if (!bill) {
        await waSendText(env, from, 'مقدرتش أطلع من الصورة دي فاتورة واضحة 🙏 جرّب صورة أوضح للمبلغ والمعاد.');
        return;
      }
      await waSendText(env, from, await billSave(env, from, bill.vendor, bill.amount, bill.dueAt));
      return;
    }

    // علبة دوا؟
    if (/(دوا|دواء|علاج|حبوب|كبسول|مرهم|شراب|قطره|لبوس)/.test(capN)) {
      await answer(env, {
        channel: 'wa',
        to: from,
        memKey: from,
        text: '',
        isButton: false,
        memoryText: '[صورة دوا]',
        systemExtras: [MEDICINE_PROMPT],
        parts: [{ inline_data: { mime_type: media.mime, data: toBase64(media.buffer) } }, { text: 'اقرا العلبة دي واشرحها.' }],
      });
      return;
    }

    // احفظ؟
    if (/(احفظ|سجل|خلي بالك)/.test(capN) && env.DB) {
      const text = await geminiParts(env, {
        system: [OCR_PROMPT],
        parts: [{ inline_data: { mime_type: media.mime, data: toBase64(media.buffer) } }, { text: 'استخرج النص.' }],
        maxTokens: 800,
      });
      if (!text) {
        await waSendText(env, from, 'مقدرتش أقرا نص واضح في الصورة دي 🙏 جرّب صورة أوضح.');
        return;
      }
      await waSendText(env, from, await notesSave(env, from, clip(text.replace(/\s+/g, ' '), 60), text));
      return;
    }
    const instruction = caption
      ? `المستخدم بعت الصورة دي وكتب معاها: "${clip(caption, 400)}". اقرا الصورة وساعده في اللي بيسأل عنه: شرح، ترجمة، حل واجب، تلخيص، أو تصحيح ألماني.`
      : IMAGE_INSTRUCTION;
    await answer(env, {
      channel: 'wa',
      to: from,
      memKey: from,
      text: '',
      isButton: false,
      memoryText: caption ? `[صورة] ${caption}` : '[صورة]',
      parts: [{ inline_data: { mime_type: media.mime, data: toBase64(media.buffer) } }, { text: instruction }],
    });
    return;
  }

  // ملف (PDF أو نص)
  if (kind === 'document') {
    const doc = msg.document || {};
    const name = clip(String(doc.filename || 'ملف'), 60);
    const media = await downloadWaMedia(env, doc.id, MAX_DOC_BYTES);
    if (!media) {
      await waSendText(env, from, `مقدرتش أفتح الملف ده 🙏 (الحد ${Math.round(MAX_DOC_BYTES / 1048576)} ميجا). جرّب ملف أصغر أو ابعت الصفحات صورة.`);
      return;
    }
    const mime = String(media.mime || doc.mime_type || '').toLowerCase();
    if (mime.indexOf('pdf') >= 0) {
      await answer(env, {
        channel: 'wa',
        to: from,
        memKey: from,
        text: '',
        isButton: false,
        memoryText: `[ملف PDF] ${name}`,
        parts: [
          { inline_data: { mime_type: 'application/pdf', data: toBase64(media.buffer) } },
          { text: `الملف اسمه «${name}». لخّصه بالمصري في ٥–٨ نقاط قصيرة، واذكر أهم أرقام أو تواريخ أو التزامات فيه. لو هو امتحان أو واجب، قول المطلوب وابدأ ساعدني. لو هو عقد أو ورقة رسمية، نبّهني أراجعها بنفسي.` },
        ],
      });
      return;
    }
    if (mime.indexOf('text/') === 0 || mime.indexOf('json') >= 0) {
      let body = '';
      try {
        body = new TextDecoder('utf-8').decode(new Uint8Array(media.buffer));
      } catch (err) {
        body = '';
      }
      if (!body.trim()) {
        await waSendText(env, from, 'الملف فاضي أو مش نص واضح 🙏');
        return;
      }
      await answer(env, {
        channel: 'wa',
        to: from,
        memKey: from,
        text: '',
        isButton: false,
        memoryText: `[ملف] ${name}`,
        parts: [{ text: `ده محتوى ملف اسمه «${name}»:\n\n${clip(body, 60000)}\n\nلخّصه بالمصري في نقاط، وقول أهم حاجة فيه.` }],
      });
      return;
    }
    await waSendText(env, from, `مقدرتش أقرا النوع ده من الملفات (${mime || 'غير معروف'}) 🙏 ابعتلي PDF أو صورة أو نص.`);
    return;
  }

  if (!text) {
    await waSendText(env, from, 'ابعتلي رسالة نصية أو صوتية أو صورة أو ملف PDF 🙏');
    return;
  }

  if (text.length > MAX_INPUT_CHARS) {
    await waSendText(env, from, 'رسالتك طويلة أوي عليّا 🙏 اختصرها شوية وابعتها تاني.');
    return;
  }

  // فيديو؟ الطلب بيتسجل هنا ومش بيروح للعقل
  if (await videoHandle(env, from, text)) return;

  await answer(env, { channel: 'wa', to: from, text, memKey: from, isButton });
}

// ---------- تليجرام: تحديث واحد ----------

async function handleTelegram(env, update) {
  if (!env.TELEGRAM_TOKEN || !update) return;

  let userId = '';
  let chatId = '';
  let text = '';
  let isButton = false;
  let callbackId = '';
  let transcript = '';

  if (update.callback_query) {
    const cq = update.callback_query;
    callbackId = cq.id;
    userId = String((cq.from && cq.from.id) || '');
    chatId = String((cq.message && cq.message.chat && cq.message.chat.id) || userId);
    const raw = String(cq.data || '');
    if (/^opt\d+$/.test(raw)) {
      const mem = await memGet(env, `tg:${userId}`);
      const idx = Number(raw.slice(3));
      text = (Array.isArray(mem.lastChoices) && mem.lastChoices[idx]) || raw;
    } else {
      const found = BUTTONS.find((b) => b.id === raw);
      text = found ? found.ask : raw;
      isButton = true;
    }
    await tgCall(env, 'answerCallbackQuery', { callback_query_id: callbackId });
  } else if (update.message) {
    const m = update.message;
    userId = String((m.from && m.from.id) || '');
    chatId = String((m.chat && m.chat.id) || userId);
    if (typeof m.text === 'string') text = m.text.trim();
    else if (m.voice || m.audio) text = '__voice__';
  } else {
    return;
  }

  if (!userId) return;

  if (await seenBefore(env, `tg:${chatId}:${(update.message && update.message.message_id) || callbackId}`)) return;

  const allowed = await isAllowed(env, userId, env.TG_ALLOWED_IDS);

  if (!allowed) {
    const code = String(env.ACCESS_CODE || '').trim();
    if (text && text !== '__voice__' && code && text === code) {
      const ok = await activate(env, userId);
      await tgSend(
        env,
        chatId,
        ok ? 'تمام ✅ الكود صح، اتفتحتلك الصلاحية. ابعت سؤالك دلوقتي.' : 'الكود صح ✅ بس لازم صاحب البوت يضيف ايديك.',
        false
      );
      return;
    }
    console.log('TG_UNKNOWN_ID', userId);
    await tgSend(env, chatId, 'أهلًا 👋 البوت دا خاص ومحتاج كود. لو معاك الكود ابعتهولي في رسالة لوحدها.', false);
    return;
  }

  if (text === '__voice__') {
    await tgSend(env, chatId, 'الصوت على تليجرام لسه مش متفعّل. ابعتلي نص دلوقتي 🙏', false);
    return;
  }

  if (!text) {
    await tgSend(env, chatId, 'ابعتلي رسالة نصية بس دلوقتي 🙏', false);
    return;
  }

  if (text.length > MAX_INPUT_CHARS) {
    await tgSend(env, chatId, 'رسالتك طويلة أوي عليّا 🙏 اختصرها شوية وابعتها تاني.', false);
    return;
  }

  await answer(env, { channel: 'tg', to: chatId, text, memKey: `tg:${userId}`, isButton, transcript });
}

// ---------- رسالة الصباح ----------

function greetingText(mem, extras) {
  const who = mem && (mem.call || mem.name);
  const name = who ? ` يا ${who}` : '';
  const topic = mem && mem.recent && mem.recent.length ? mem.recent[mem.recent.length - 1] : '';
  const base = topic
    ? `صباح الخير${name} ☀️\nإحنا وقفنا عند: «${clip(topic, 90)}».\nتحب نكمل من هناك، ولا نبدأ حاجة جديدة النهاردة؟`
    : `صباح الخير${name} ☀️\nجاهزين نكمل الألماني النهاردة؟`;
  return extras ? `${base}\n\n${extras}` : base;
}

async function sendGreetings(env) {
  const now = Date.now();
  const today = cairoDay(now);
  const users = await memList(env, 50);
  const extras = await dailyExtras(env);
  let sent = 0;
  let skipped = 0;

  for (const item of users) {
    const mem = item.mem || emptyMemory();
    if (mem.lastGreet === today) {
      skipped += 1;
      continue;
    }

    const isTg = String(item.key).indexOf('tg:') === 0;

    // واتساب: بنبعت بس لو نافذة الـ٢٤ ساعة مفتوحة
    if (!isTg) {
      const last = Number(mem.lastInboundAt || 0);
      if (!last || now - last > WA_WINDOW_MS) {
        skipped += 1;
        continue;
      }
    }

    const body = greetingText(mem, extras);

    try {
      if (isTg) {
        await tgSend(env, String(item.key).slice(3), body, true);
      } else {
        await waSendButtons(env, String(item.key), body);
      }
      mem.lastGreet = today;
      await memSet(env, item.key, mem);
      sent += 1;
    } catch (err) {
      console.log('GREET_ERROR', item.key, String(err && err.message));
    }
  }

  console.log('GREETINGS_DONE', 'sent', sent, 'skipped', skipped);
  return { sent, skipped };
}

// ---------- الـCron ----------

async function tick(env) {
  // رسالة الصبح: بتتنفذ بس في ساعة ٨ بتوقيت القاهرة، ومحمية بـlastGreet
  if (cairoHourNow() === 8) {
    try {
      await sendGreetings(env);
    } catch (err) {
      console.log('GREET_CRON_ERROR', String(err && err.message));
    }
  }
  await fireReminders(env);
  await elderTick(env);
  await bridgeTick(env);
}

// ================= جسر الفيديو (Video bridge) =================
// عمرو يطلب فيديو على واتساب → البوت يسجّل الطلب في D1 →
// الرندر (بره كلاودفلير) بيسحب الطلب، يجهّز الفيديو، ويرفعه →
// البوت يبعته على واتساب. الملفات بتتخزن في KV باسم VIDEO.

const BRIDGE_PATH = '/bridge/';
const BRIDGE_MAX_VIDEO = 16 * 1024 * 1024; // حد واتساب للفيديو
const BRIDGE_KEEP_TTL = 60 * 60 * 24 * 14;
let bridgeReady = false;

const BRIDGE_ACTIVE = ['scripting', 'queued', 'claimed', 'audio', 'ready'];

const VIDEO_STATUS_RX = /(فين|ايه حالة|إيه حالة|حالة|أخبار|اخبار|وصل ايه)\s*(الفيديو|فيديو)/;
const VIDEO_RETRY_RX = /(ابعت|ابعته|هات|نزّل|نزل|وصّل)\s*(لي|لى|لىّ)?\s*(الفيديو|فيديو)/;
const VIDEO_CANCEL_RX = /(الغي|ألغي|الغى|أوقف|اوقف|وقف|بلاش|كسل)\s*(الفيديو|فيديو)/;
const VIDEO_LINK_RX = /^(اربط|ربط|وصل)\s*(الوصلة|الوصله)/;
const VIDEO_REQ_RX = /(?:^|\s)(?:اعمل|إعمل|اعملي|عملي|عايز|عاوز|محتاج|اطلع|طلع|سجل|سجّل|هات)(?:\s+(?:لي|لى|لىّ|لّي))?\s+(?:فيديو|ڤيديو|فديو|video)/i;
const VIDEO_BARE_RX = /^\s*(?:فيديو|ڤيديو|فديو)\s+(?:عن|على)\s+\S/i;
const VIDEO_TOPIC_RX = /(?:فيديو|ڤيديو|فديو|video)\s*(?:عن|على|بيشرح|يشرح|شرح|بيتكلم عن|عن موضوع)\s+(.+)$/i;

async function bridgeEnsure(env) {
  if (bridgeReady) return !!env.DB;
  if (!env.DB) return false;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS video_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, prompt TEXT NOT NULL, status TEXT NOT NULL, note TEXT, video_key TEXT, video_token TEXT, video_url TEXT, script TEXT, wa_media_id TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS bridge_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'
  ).run();
  bridgeReady = true;
  return true;
}

async function bridgeMetaGet(env, k) {
  try {
    const row = await env.DB.prepare('SELECT v FROM bridge_meta WHERE k = ?1').bind(k).first();
    return row ? String(row.v) : '';
  } catch (err) {
    return '';
  }
}

async function bridgeMetaSet(env, k, v) {
  await env.DB.prepare(
    'INSERT INTO bridge_meta (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v'
  ).bind(k, String(v)).run();
}

function bridgeSame(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function bridgeJson(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function bridgeToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function bridgeJob(env, id) {
  return env.DB.prepare(
    'SELECT id, owner, prompt, status, note, video_key, video_token, video_url, script, created_at, updated_at FROM video_jobs WHERE id = ?1'
  ).bind(id).first();
}

async function bridgeSetJob(env, id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k} = ?${i + 2}`).join(', ');
  const values = keys.map((k) => fields[k]);
  await env.DB.prepare(`UPDATE video_jobs SET ${sets}, updated_at = ?${keys.length + 2} WHERE id = ?1`)
    .bind(id, ...values, Date.now())
    .run();
}

async function bridgeActiveJob(env, owner) {
  return env.DB.prepare(
    "SELECT id, owner, prompt, status, note, video_key, video_token, video_url, script, created_at, updated_at FROM video_jobs WHERE owner = ?1 AND status IN ('scripting','queued','claimed','audio','ready') ORDER BY id DESC LIMIT 1"
  ).bind(owner).first();
}

// ---------- إرسال الفيديو على واتساب ----------

async function waUploadVideo(env, buffer, filename) {
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'video/mp4');
    form.append('file', new Blob([buffer], { type: 'video/mp4' }), filename || 'pharon.mp4');
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/media`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      body: form,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.id) {
      console.log('WA_MEDIA_UPLOAD_FAILED', res.status, clip(JSON.stringify(data || {}), 300));
      return null;
    }
    return String(data.id);
  } catch (err) {
    console.log('WA_MEDIA_UPLOAD_ERROR', String(err && err.message));
    return null;
  }
}

async function waSendVideo(env, to, video, caption) {
  const body = { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'video', video };
  if (caption) body.video = { ...video, caption: clip(caption, 900) };
  try {
    const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.log('WA_VIDEO_SEND_FAILED', res.status, clip(detail, 400));
      return { ok: false, error: `graph ${res.status}: ${clip(detail, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    console.log('WA_VIDEO_SEND_ERROR', String(err && err.message));
    return { ok: false, error: String(err && err.message) };
  }
}

async function bridgeDeliver(env, job) {
  if (!job) return { ok: false, error: 'no job' };

  // الطريق الأساسي: رابط عام (GitHub release) — مفيش بايتات بتعدي على الووركر
  if (job.video_url) {
    const caption = `🎬 الفيديو جاهز\n«${clip(job.prompt, 120)}»`;
    const out = await waSendVideo(env, job.owner, { link: job.video_url }, caption);
    if (out.ok) {
      await bridgeSetJob(env, job.id, { status: 'sent', error: null });
      return { ok: true, sent: true, via: 'link' };
    }
    await bridgeSetJob(env, job.id, { status: 'ready', error: clip(out.error || 'send failed', 300) });
    return { ok: true, sent: false, error: out.error };
  }

  if (!env.VIDEO) return { ok: false, error: 'no VIDEO KV binding' };
  if (!job.video_key) return { ok: false, error: 'no file stored' };
  let buffer = null;
  try {
    buffer = await env.VIDEO.get(job.video_key, 'arrayBuffer');
  } catch (err) {
    return { ok: false, error: 'kv read: ' + String(err && err.message) };
  }
  if (!buffer || !buffer.byteLength) return { ok: false, error: 'file gone from KV' };

  const caption = `🎬 الفيديو جاهز\n«${clip(job.prompt, 120)}»`;
  let result = { ok: false, error: 'not tried' };

  const mediaId = await waUploadVideo(env, buffer, `pharon-${job.id}.mp4`);
  if (mediaId) {
    result = await waSendVideo(env, job.owner, { id: mediaId }, caption);
    if (result.ok) {
      await bridgeSetJob(env, job.id, { status: 'sent', wa_media_id: mediaId, error: null });
      return { ok: true, sent: true, via: 'media' };
    }
  }

  // بديل: رابط مؤقت بيتحمّل منه واتساب نفسه
  const origin = await bridgeMetaGet(env, 'origin');
  if (origin && job.video_token) {
    const link = `${origin}${BRIDGE_PATH}file/${job.id}?t=${job.video_token}`;
    const alt = await waSendVideo(env, job.owner, { link }, caption);
    if (alt.ok) {
      await bridgeSetJob(env, job.id, { status: 'sent', error: null });
      return { ok: true, sent: true, via: 'link' };
    }
    result = alt;
  }

  await bridgeSetJob(env, job.id, { status: 'ready', error: clip(result.error || 'send failed', 300) });
  return { ok: true, sent: false, error: result.error };
}


// ---------- تشغيل الرندر على GitHub Actions ----------

async function bridgeDispatch(env, jobId) {
  const repo = String(env.GH_REPO || '').trim();
  const token = String(env.GH_TOKEN || '').trim();
  if (!repo || !token) return false;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${String(env.GH_WORKFLOW || 'render.yml')}/dispatches`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'pharon-worker',
      },
      body: JSON.stringify({ ref: String(env.GH_REF || 'main'), inputs: { job: String(jobId) } }),
    });
    if (!res.ok) console.log('BRIDGE_DISPATCH_FAILED', res.status, clip(await res.text().catch(() => ''), 200));
    return res.ok;
  } catch (err) {
    console.log('BRIDGE_DISPATCH_ERROR', String(err && err.message));
    return false;
  }
}

// ---------- فارون بيكتب الفيديو بنفسه ----------

const VIDEO_VOICE = 'Alnilam';
const VIDEO_MAX_LINES = 26;
const VIDEO_MIN_LINES = 10;

const SCRIPT_PROMPT = `PHARON_SCRIPT_V1
انت كاتب سكربتات «قاعدة في دقيقتين» بتاعة قناة Los Germ3n بتاعة عمرو (Herr Amr).
المطلوب: خطة فيديو عمودي (1080×1920) بيشرح قاعدة ألمانية بسيطة في دقيقتين تقريبًا.

الشكل الثابت:
1) أول سطر صدمة قصير جدًا (٥–٨ كلمات) يبدأ بسؤال أو مقارنة، من غير مقدمات ولا ترحيب.
2) سطرين يوضحوا الفكرة من غير مصطلح.
3) القاعدة نفسها في سطر واحد واضح.
4) أهم نقطة (اللي بتلخبط الناس) في سطر أو سطرين.
5) من ٣ لـ٥ أمثلة ألمانية قصيرة، كل مثال سطر لوحده.
6) إزاي يعرفها بسرعة: كلمات إشارة أو أفعال في سطرين.
7) مثال محلول واحد (جملة كاملة).
8) سؤالين للجمهور في الآخر (جملة ناقصة يكمّلها).
9) خاتمة قصيرة: «اكتب إجابتك في الكومنتات» + موضوع الفيديو الجاي.

قواعد صارمة:
- العربي بالمصري العامي، دافي ومباشر، زي مدرس شاب بيشرح لصاحبه. مفيش فصحى ولا مقدمات ولا «أهلاً بكم».
- الألماني لازم يكون صح ١٠٠٪: أدوات التعريف والحالات والتصريف. الأمثلة قصيرة (٤–٨ كلمات).
- كل سطر هو كارت واحد على الشاشة، يعني سطر واحد = فكرة واحدة، ومن غير رموز ولا ماركداون ولا إيموجي.
- الأرقام والحروف الألمانية بالحروف اللاتينية.
- عدد السطور من ${VIDEO_MIN_LINES} لـ${VIDEO_MAX_LINES}.

رجّع JSON بس، بالشكل ده بالظبط:
{"title":"عنوان قصير للفيديو","lines":[{"id":"a01","lang":"ar","text":"اللي بيتقال"},{"id":"d01","lang":"de","text":"Ich gebe dem Mann das Buch.","big":true}]}

الحقول الاختيارية في السطر: "big":true (مثال ألماني كبير في نص الشاشة)، "boxed":true (كارت قاعدة)، "display" (النص المكتوب لو مختلف عن اللي بيتقال، زي فراغات السؤال).
الترتيب: a01 ثم a02… للعربي، وd01 ثم d02… للألماني، وكل سطر له id مميز بالترتيب اللي هيظهر بيه.`;

function bridgeCards(script) {
  const lines = (script && Array.isArray(script.lines)) ? script.lines : [];
  const out = [];
  const seen = new Set();
  for (const raw of lines) {
    const text = clip(String(raw.text || '').replace(/\s+/g, ' ').trim(), 220);
    if (!text) continue;
    let id = String(raw.id || '').replace(/[^a-zA-Z0-9_]/g, '');
    if (!id || seen.has(id)) id = (raw.lang === 'de' ? 'd' : 'a') + String(out.length + 1).padStart(2, '0');
    seen.add(id);
    const card = { id, lang: raw.lang === 'de' ? 'de' : 'ar', text };
    if (raw.big) card.big = true;
    if (raw.boxed) card.boxed = true;
    if (raw.display) {
      const disp = clip(String(raw.display).replace(/\s+/g, ' ').trim(), 120);
      if (disp && disp !== text) card.display = disp;
    }
    if (Array.isArray(raw.highlight) && raw.highlight.length) {
      card.highlight = raw.highlight.filter((n) => Number.isInteger(n) && n >= 0).slice(0, 8);
    }
    out.push(card);
  }
  return out;
}

async function bridgeWriteScript(env, job) {
  try {
    const raw = await gemini(env, [SCRIPT_PROMPT], `موضوع الفيديو: ${job.prompt}`, 2600, true);
    const parsed = parseLooseJson(raw || '');
    const cards = bridgeCards(parsed);
    if (cards.length < 6) throw new Error('script too short: ' + cards.length);
    const script = { title: clip((parsed && parsed.title) || job.prompt, 120), lines: cards };
    await bridgeSetJob(env, job.id, { status: 'queued', script: JSON.stringify(script), error: null });
    await bridgeDispatch(env, job.id);
    return script;
  } catch (err) {
    const msg = String((err && err.message) || err);
    console.log('BRIDGE_SCRIPT_FAILED', job.id, msg);
    await bridgeSetJob(env, job.id, { status: 'failed', error: 'مقدرتش أكتب سكربت الفيديو: ' + clip(msg, 120) });
    await waSendText(env, job.owner, `⚠️ مقدرتش أجهّز سكربت «${clip(job.prompt, 60)}». جرّب تبعته تاني بصيغة أوضح.`);
    return null;
  }
}

const AR_STYLE = 'warm Egyptian Arabic teacher, natural and energetic, like explaining to a friend';
const DE_STYLE = 'native German, clear and calm, natural pronunciation';

// حوار بصوتين في طلب واحد: نبعت النص بأسماء المتكلمين ونطلب صوتين.
// لو الموديل رفض الشكل ده، بترجع null والبريدج بيرجع لطلب لكل صوت.
async function bridgeTtsMulti(env, items, voices) {
  if (!env.GEMINI_API_KEY) return null;
  const text = items
    .map((m) => `${m.speaker || (m.voice === voices[1] ? 'B' : 'A')}: ${m.text}`)
    .join('\n')
    .slice(0, MAX_TTS_CHARS * 2);
  const body = {
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: [
            { speaker: 'A', voiceConfig: { prebuiltVoiceConfig: { voiceName: voices[0] } } },
            { speaker: 'B', voiceConfig: { prebuiltVoiceConfig: { voiceName: voices[1] } } },
          ],
        },
      },
    },
  };
  for (const model of ttsModelList(env)) {
    try {
      const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        console.log('BRIDGE_TTS_MULTI_REFUSED', model, res.status, clip(data && data.error && data.error.message, 160));
        continue;
      }
      const chunk = findAudioChunk(data);
      if (chunk && chunk.data) return fromBase64(chunk.data);
    } catch (err) {
      console.log('BRIDGE_TTS_MULTI_ERROR', model, String(err && err.message));
    }
  }
  return null;
}

async function bridgeTtsKey(voice, style, text) {
  const norm = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${voice}|${style}|${norm}`));
  const hex = Array.from(new Uint8Array(buf)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  return 'tts:' + hex;
}

// صوت السطر الواحد — نفس محرك الصوت اللي البوت بيرد بيه، باختيار الصوت
async function bridgeTts(env, text, voice, style) {
  if (!env.GEMINI_API_KEY) return null;
  const spoken = clip(String(text || '').replace(/[*_`#>]/g, ' ').replace(/\s+/g, ' ').trim(), MAX_TTS_CHARS);
  if (!spoken) return null;
  const chosen = String(voice || env.VIDEO_VOICE || VIDEO_VOICE);
  for (const model of ttsModelList(env)) {
    try {
      const res = await fetch(INTERACTIONS, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          model,
          input: [{
            type: 'user_input',
            content: [{ type: 'text', text: spoken, annotations: [{ type: 'speech_metadata', style: String(style || 'warm and friendly') }] }],
          }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: chosen }] },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        console.log('BRIDGE_TTS_FAILED', model, res.status, clip(data && data.error && data.error.message, 200));
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }
      const chunk = findAudioChunk(data);
      if (chunk && chunk.data) return fromBase64(chunk.data);
    } catch (err) {
      console.log('BRIDGE_TTS_ERROR', model, String(err && err.message));
    }
  }
  return null;
}

// ---------- أوامر عمرو في واتساب ----------

function bridgeTopic(text) {
  const m = String(text || '').match(VIDEO_TOPIC_RX);
  let topic = m ? m[1] : String(text || '');
  topic = topic
    .replace(/^(?:اعمل|إعمل|اعملي|عملي|عايز|عاوز|محتاج|اطلع|طلع|سجل|سجّل|هات)\s+/i, '')
    .replace(/^(?:لي|لى|لىّ|لّي)\s+/i, '')
    .replace(/^(?:فيديو|ڤيديو|فديو|video)\s*/i, '')
    .replace(/^[\s:،,.\-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (topic.replace(/\s/g, '').length < 2) return '';
  return clip(topic, 300);
}

function bridgeStatusText(job) {
  if (!job) return 'مفيش فيديو مطلوب دلوقتي. لو عايز واحد اكتب: اعمل فيديو عن …';
  const topic = clip(job.prompt, 80);
  if (job.status === 'scripting') return `✍️ بكتب سكربت «${topic}» دلوقتي.`;
  if (job.status === 'queued') return `📥 طلبك «${topic}» متسجل ولسه في الطابور.`;
  if (job.status === 'claimed') return `⏳ «${topic}» بدأت فيه، وبياخد شوية وقت.`;
  if (job.status === 'audio') return `🎙️ «${topic}» بيسجل الصوت دلوقتي، وبعده الرندر.`;
  if (job.status === 'ready') return `📦 «${topic}» جاهز بس مبعتهوش. اكتب: ابعت الفيديو`;
  if (job.status === 'sent') return `✅ «${topic}» اتبعت. لو مش لاقيه فوق قولي.`;
  if (job.status === 'failed') return `⚠️ «${topic}» وقف: ${clip(job.error || job.note || 'مشكلة في الرندر', 160)}`;
  return `حالة «${topic}»: ${job.status}`;
}

// بترجع true لو الرسالة اتستهلكت هنا ومش لازم تروح للعقل
async function videoHandle(env, owner, text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const t = raw.replace(/[أإآ]/g, 'ا');

  // ربط الوصلة من جديد
  if (VIDEO_LINK_RX.test(t)) {
    if (!(await bridgeEnsure(env))) {
      await waSendText(env, owner, 'الميزة دي محتاجة D1 متوصل على البوت.');
      return true;
    }
    await env.DB.prepare("DELETE FROM bridge_meta WHERE k = 'bkey'").run();
    await waSendText(env, owner, 'تمام ✅ مسحت الوصلة. شغّل الرندر تاني وهو هيتربط لوحده.');
    return true;
  }

  const wantsStatus = VIDEO_STATUS_RX.test(t);
  const wantsRetry = VIDEO_RETRY_RX.test(t);
  const wantsCancel = VIDEO_CANCEL_RX.test(t);
  const wantsNew = !wantsStatus && !wantsRetry && !wantsCancel && (VIDEO_REQ_RX.test(t) || VIDEO_BARE_RX.test(raw));

  if (!wantsStatus && !wantsRetry && !wantsCancel && !wantsNew) return false;

  if (!(await bridgeEnsure(env))) {
    await waSendText(env, owner, 'الفيديوهات محتاجة D1 متوصل على البوت الأول.');
    return true;
  }

  const active = await bridgeActiveJob(env, owner);

  if (wantsCancel) {
    if (!active) {
      await waSendText(env, owner, 'مفيش فيديو شغال دلوقتي أصلاً.');
      return true;
    }
    await bridgeSetJob(env, active.id, { status: 'canceled' });
    await waSendText(env, owner, `تمام، لغيت «${clip(active.prompt, 80)}».`);
    return true;
  }

  if (wantsStatus) {
    await waSendText(env, owner, bridgeStatusText(active));
    return true;
  }

  if (wantsRetry) {
    if (active && active.status === 'ready') {
      const out = await bridgeDeliver(env, active);
      if (!out.sent) {
        await waSendText(env, owner, `حاولت أبعته ومقدرتش 🙏 السبب: ${clip(out.error || '', 160)}\nهحاول تاني لوحده.`);
      }
      return true;
    }
    await waSendText(env, owner, 'مفيش فيديو مستني يتبعت دلوقتي.');
    return true;
  }

  // طلب جديد
  if (active && active.status === 'ready') {
    const out = await bridgeDeliver(env, active);
    if (!out.sent) {
      await waSendText(env, owner, `فيه فيديو جاهز لسه ماوصلش: «${clip(active.prompt, 80)}» — هحاول أبعته تاني.`);
      return true;
    }
  } else if (active) {
    await waSendText(
      env,
      owner,
      `فيه فيديو شغال عندي دلوقتي: «${clip(active.prompt, 80)}».\nأول ما يخلص هبعتهولك. لو عايز تلغيه اكتب: الغي الفيديو`
    );
    return true;
  }


  const topic = bridgeTopic(raw);
  if (!topic) {
    await waSendText(env, owner, 'اكتب الموضوع بعد كلمة فيديو، مثال: اعمل فيديو عن الأكوزاتيف.');
    return true;
  }

  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO video_jobs (owner, prompt, status, note, created_at, updated_at) VALUES (?1, ?2, 'scripting', '', ?3, ?3)"
  ).bind(owner, topic, now).run();

  await waSendText(
    env,
    owner,
    `تمام 👌 سجلت الطلب: «${clip(topic, 120)}».\nهكتب السكربت وأسجّل الصوت وأعمل الفيديو، ويوصلك هنا أول ما يخلص (من ربع لنص ساعة تقريبًا).\nتعرف حالته في أي وقت بـ: فين الفيديو`
  );

  // بعد الرد: فارون بيكتب سكربت الفيديو بنفسه
  const row = await env.DB.prepare(
    'SELECT id, owner, prompt FROM video_jobs WHERE owner = ?1 ORDER BY id DESC LIMIT 1'
  ).bind(owner).first();
  if (row) await bridgeWriteScript(env, row);
  return true;
}

// إعادة محاولة إرسال أي فيديو جاهز ولسه ماوصلش (بيتنادى من الـCron كل ٥ دقايق)
async function bridgeTick(env) {
  if (!env.DB || !env.VIDEO) return;
  try {
    if (!(await bridgeEnsure(env))) return;
    const cutoff = Date.now() - 10 * 60 * 1000;
    const rows = await env.DB.prepare(
      "SELECT id, owner, prompt, status, note, video_key, video_token, video_url, script, created_at, updated_at FROM video_jobs WHERE status = 'ready' AND updated_at < ?1 ORDER BY id LIMIT 3"
    ).bind(cutoff).all();
    for (const job of (rows && rows.results) || []) {
      const out = await bridgeDeliver(env, job);
      if (!out.sent) await bridgeSetJob(env, job.id, { status: 'ready', error: clip(out.error || '', 300) });
    }

    // سكربت وقع في النص؟ جرّب تاني مرة، وبعدها اقفله
    const scriptStale = Date.now() - 4 * 60 * 1000;
    const scriptStuck = await env.DB.prepare(
      "SELECT id, owner, prompt FROM video_jobs WHERE status = 'scripting' AND updated_at < ?1 ORDER BY id LIMIT 2"
    ).bind(scriptStale).all();
    for (const job of (scriptStuck && scriptStuck.results) || []) {
      const age = Date.now() - Number(job.updated_at || 0);
      if (age > 40 * 60 * 1000) {
        await bridgeSetJob(env, job.id, { status: 'failed', error: 'السكربت ماخلصش' });
        await waSendText(env, job.owner, `⚠️ فيديو «${clip(job.prompt, 60)}» وقف عند كتابة السكربت. ابعته تاني وأنا أحاول.`);
      } else {
        await bridgeSetJob(env, job.id, { updated_at: Date.now() });
        await bridgeWriteScript(env, job);
      }
    }

    // طلب قعد ساعات في النص من غير ما يتحرك؟ مايفضلش قافل الطابور
    const staleBefore = Date.now() - 6 * 60 * 60 * 1000;
    const stuck = await env.DB.prepare(
      "SELECT id, owner, prompt FROM video_jobs WHERE status IN ('claimed','audio') AND updated_at < ?1 ORDER BY id LIMIT 3"
    ).bind(staleBefore).all();
    for (const job of (stuck && stuck.results) || []) {
      await bridgeSetJob(env, job.id, { status: 'failed', error: 'الطلب قعد ٦ ساعات من غير ما يتحرك' });
      await waSendText(env, job.owner, `⚠️ فيديو «${clip(job.prompt, 80)}» قعد فترة طويلة من غير ما يتحرك، فقفلته. لو عايزه تاني ابعته من جديد.`);
    }
  } catch (err) {
    console.log('BRIDGE_TICK_ERROR', String(err && err.message));
  }
}

// ---------- مسارات /bridge/* ----------

async function bridgeRoute(request, url, env) {
  if (!url.pathname.startsWith(BRIDGE_PATH)) return null;
  const path = url.pathname.slice(BRIDGE_PATH.length).replace(/\/+$/, '');
  const method = request.method;

  if (path === 'ping') return bridgeJson({ ok: true, bridge: 1, db: !!env.DB, kv: !!env.VIDEO });

  if (!env.DB) return bridgeJson({ error: 'no D1 binding' }, 503);

  // رابط تحميل عام للفيديو (واتساب نفسه بيحمّل منه) — بيتحمي بتوكن عشوائي
  if (path.startsWith('file/')) {
    const id = path.slice(5);
    const token = url.searchParams.get('t') || '';
    const row = await env.DB.prepare('SELECT video_token, video_key FROM video_jobs WHERE id = ?1').bind(id).first();
    if (!row || !row.video_key || !bridgeSame(row.video_token, token)) return bridgeJson({ error: 'not found' }, 404);
    if (!env.VIDEO) return bridgeJson({ error: 'no VIDEO KV binding' }, 503);
    const buf = await env.VIDEO.get(row.video_key, 'arrayBuffer');
    if (!buf) return bridgeJson({ error: 'gone' }, 404);
    return new Response(buf, {
      headers: { 'content-type': 'video/mp4', 'content-length': String(buf.byteLength), 'cache-control': 'no-store' },
    });
  }

  if (!(await bridgeEnsure(env))) return bridgeJson({ error: 'db init failed' }, 503);

  // أول مرة: الرندر بيسجّل مفتاحه بنفسه (مفيش سر بيتكتب في الداشبورد)
  if (path === 'hello' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const key = body && String(body.key || '');
    if (!key || key.length < 24) return bridgeJson({ error: 'key too short' }, 400);
    const existing = await bridgeMetaGet(env, 'bkey');
    if (existing && !bridgeSame(existing, key)) return bridgeJson({ error: 'already_registered' }, 403);
    await bridgeMetaSet(env, 'bkey', key);
    return bridgeJson({ ok: true, registered: true });
  }

  const key = url.searchParams.get('key') || '';
  const stored = await bridgeMetaGet(env, 'bkey');
  if (!stored) return bridgeJson({ error: 'no bridge key yet' }, 401);
  if (!bridgeSame(stored, key)) return bridgeJson({ error: 'bad key' }, 401);

  const origin = url.origin;
  if (origin && !/^http:\/\/localhost/.test(origin)) await bridgeMetaSet(env, 'origin', origin);

  if (path === 'next' && method === 'GET') {
    const job = await env.DB.prepare(
      "SELECT id, owner, prompt, status, note, video_url, script, created_at, updated_at FROM video_jobs WHERE status IN ('queued','claimed','audio') ORDER BY id LIMIT 1"
    ).first();
    if (!job) return bridgeJson({ job: null });
    if (job.status === 'queued') {
      await bridgeSetJob(env, job.id, { status: 'claimed' });
      job.status = 'claimed';
    }
    return bridgeJson({ job });
  }

  if (path === 'progress' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const id = body && body.id;
    const state = body && String(body.state || 'claimed');
    if (!id) return bridgeJson({ error: 'id required' }, 400);
    if (!BRIDGE_ACTIVE.includes(state)) return bridgeJson({ error: 'bad state' }, 400);
    await bridgeSetJob(env, id, { status: state, note: clip(body.note || '', 300) });
    return bridgeJson({ ok: true });
  }

  if (path === 'result' && method === 'POST') {
    const ctype = String(request.headers.get('content-type') || '');
    if (ctype.indexOf('application/json') === 0) {
      const body = await request.json().catch(() => null);
      const jid = body && body.id;
      const url = body && String(body.url || '');
      if (!jid || !/^https:\/\//.test(url)) return bridgeJson({ error: 'id and https url required' }, 400);
      const job = await bridgeJob(env, jid);
      if (!job) return bridgeJson({ error: 'no such job' }, 404);
      await bridgeSetJob(env, jid, { status: 'ready', video_url: url, error: null });
      const fresh = await bridgeJob(env, jid);
      const out = await bridgeDeliver(env, fresh);
      return bridgeJson({ ok: true, sent: !!out.sent, via: out.via || null, error: out.error || null });
    }

    if (!env.VIDEO) return bridgeJson({ error: 'no VIDEO KV binding (add one named VIDEO)' }, 503);
    let form = null;
    try {
      form = await request.formData();
    } catch (err) {
      return bridgeJson({ error: 'expected multipart form' }, 400);
    }
    const id = form.get('id');
    const file = form.get('file');
    if (!id || !file || typeof file === 'string') return bridgeJson({ error: 'id and file required' }, 400);
    const job = await bridgeJob(env, id);
    if (!job) return bridgeJson({ error: 'no such job' }, 404);
    const buffer = await file.arrayBuffer();
    if (!buffer.byteLength) return bridgeJson({ error: 'empty file' }, 400);
    if (buffer.byteLength > BRIDGE_MAX_VIDEO) return bridgeJson({ error: 'file over 16 MB' }, 413);

    const videoKey = `v:${job.id}:${Date.now()}`;
    const token = bridgeToken();
    await env.VIDEO.put(videoKey, buffer, { expirationTtl: BRIDGE_KEEP_TTL });
    await bridgeSetJob(env, job.id, { status: 'ready', video_key: videoKey, video_token: token, error: null });

    const fresh = await bridgeJob(env, job.id);
    const out = await bridgeDeliver(env, fresh);
    return bridgeJson({ ok: true, sent: !!out.sent, via: out.via || null, error: out.error || null, bytes: buffer.byteLength });
  }

  if (path === 'fail' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const id = body && body.id;
    if (!id) return bridgeJson({ error: 'id required' }, 400);
    const job = await bridgeJob(env, id);
    if (!job) return bridgeJson({ error: 'no such job' }, 404);
    const reason = clip((body && body.error) || 'مشكلة في الرندر', 200);
    await bridgeSetJob(env, id, { status: 'failed', error: reason });
    await waSendText(env, job.owner, `⚠️ فيديو «${clip(job.prompt, 80)}» وقف: ${reason}\nلو تحب أجرّب تاني قولي.`);
    return bridgeJson({ ok: true });
  }

  // صوت الفيديو: طلب واحد لكل فيديو + كاش للجُمل المتكررة (حد Gemini TTS ~١٠/يوم)
  // الحوار: أكتر من صوت في نفس الطلب (multi-speaker)، ولو الموديل رفضه بنرجع طلب لكل صوت.
  if (path === 'audio' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const jid = body && body.id;
    if (!jid) return bridgeJson({ error: 'id required' }, 400);
    const job = await bridgeJob(env, jid);
    if (!job) return bridgeJson({ error: 'no such job' }, 404);
    let script = null;
    try {
      script = JSON.parse(job.script || 'null');
    } catch (err) {
      script = null;
    }
    const lines = (script && Array.isArray(script.lines)) ? script.lines : [];
    if (!lines.length) return bridgeJson({ error: 'job has no script' }, 400);

    const fallbackVoice = String(body.voice || env.VIDEO_VOICE || VIDEO_VOICE);
    const map = (body.voices && typeof body.voices === 'object') ? body.voices : {};
    const voiceOf = (line) => {
      const v = line.voice
        || (line.speaker && map[line.speaker])
        || map[line.id]
        || fallbackVoice;
      return String(v);
    };

    const cached = [];
    const misses = [];
    for (const line of lines) {
      const voice = voiceOf(line);
      const style = line.lang === 'de' ? DE_STYLE : AR_STYLE;
      const key = await bridgeTtsKey(voice, style, line.text);
      let hit = null;
      if (env.VIDEO) {
        try {
          hit = await env.VIDEO.get(key);
        } catch (err) {
          hit = null;
        }
      }
      if (hit) cached.push({ id: line.id, b64: hit });
      else misses.push({ id: line.id, text: line.text, voice, style, speaker: line.speaker || '' });
    }

    const voices = [];
    for (const m of misses) if (voices.indexOf(m.voice) < 0) voices.push(m.voice);

    const bundles = [];
    let mode = 'single';

    // حوار بصوتين: محاولة واحدة في طلب واحد
    if (voices.length === 2 && body.multi !== false && misses.length) {
      const multi = await bridgeTtsMulti(env, misses, voices);
      if (multi) {
        bundles.push({ ids: misses.map((m) => m.id), b64: toBase64(multi), voices });
        mode = 'multi';
      }
    }

    if (!bundles.length) {
      // طلب لكل صوت (لو الأصوات أكتر من اتنين، أو الموديل رفض الحوار)
      if (voices.length > 1) mode = 'per-voice';
      for (const voice of voices) {
        const own = misses.filter((m) => m.voice === voice);
        let chunk = [];
        let size = 0;
        const flush = () => {
          if (!chunk.length) return;
          bundles.push({ ids: chunk.map((c) => c.id), text: chunk.map((c) => c.text).join('\n'), voice });
          chunk = [];
          size = 0;
        };
        for (const m of own) {
          const len = m.text.length + 1;
          if (chunk.length && size + len > MAX_TTS_CHARS) flush();
          chunk.push(m);
          size += len;
        }
        flush();
      }
    }

    const out = [];
    for (const b of bundles) {
      if (b.b64) {
        out.push({ ids: b.ids, b64: b.b64, voice: 'multi' });
        continue;
      }
      const wav = await bridgeTts(env, b.text, b.voice, AR_STYLE);
      if (!wav) return bridgeJson({ error: 'tts failed' }, 502);
      out.push({ ids: b.ids, b64: toBase64(wav), voice: b.voice });
    }

    return bridgeJson({
      ok: true,
      mode,
      voices,
      requests: out.length,
      cached,
      bundles: out,
      lines: lines.map((l) => ({ id: l.id, lang: l.lang, text: l.text, voice: voiceOf(l), speaker: l.speaker || '' })),
    });
  }

  // إرجاع الكاش: الرندر بيبعت القطع اللي فصلها بعد ما ياخد الصوت مرة واحدة
  if (path === 'tts-cache' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const items = body && Array.isArray(body.items) ? body.items : [];
    if (!env.VIDEO) return bridgeJson({ error: 'no VIDEO KV binding' }, 503);
    let stored = 0;
    for (const it of items.slice(0, 60)) {
      const text = String((it && it.text) || '').trim();
      const b64 = String((it && it.b64) || '');
      if (!text || b64.length < 500) continue;
      const style = it.lang === 'de' ? DE_STYLE : AR_STYLE;
      const voice = String(it.voice || body.voice || VIDEO_VOICE);
      const key = await bridgeTtsKey(voice, style, text);
      await env.VIDEO.put(key, b64, { expirationTtl: 60 * 60 * 24 * 90 });
      stored += 1;
    }
    return bridgeJson({ ok: true, stored });
  }

  // فحص سريع: الداتا والكاش والمفتاح والتوكين — من غير ما يبعت رسالة لحد
  if (path === 'preflight' && method === 'GET') {
    const out = { ok: true, db: !!env.DB, kv: !!env.VIDEO, gemini: !!env.GEMINI_API_KEY };
    if (!env.DB) out.ok = false;
    if (env.VIDEO) {
      try {
        await env.VIDEO.put('preflight', '1', { expirationTtl: 60 });
        out.kv_write = (await env.VIDEO.get('preflight')) === '1';
        if (!out.kv_write) out.ok = false;
      } catch (err) {
        out.kv_write = false;
        out.kv_error = clip(String(err && err.message), 120);
        out.ok = false;
      }
    } else {
      out.ok = false;
    }
    try {
      const res = await fetch(`${GRAPH}/${env.PHONE_NUMBER_ID}?fields=display_phone_number,verified_name`, {
        headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      });
      const data = await res.json().catch(() => null);
      out.whatsapp = { status: res.status, ok: res.ok };
      if (!res.ok) {
        out.ok = false;
        out.whatsapp.error = clip(JSON.stringify((data && data.error) || {}), 200);
      } else {
        out.whatsapp.number = (data && data.display_phone_number) || '';
      }
    } catch (err) {
      out.whatsapp = { ok: false, error: clip(String(err && err.message), 120) };
      out.ok = false;
    }
    if (url.searchParams.get('tts') === '1') {
      const t0 = Date.now();
      const wav = await bridgeTts(env, 'اختبار', VIDEO_VOICE, AR_STYLE);
      out.tts = { ok: !!wav, ms: Date.now() - t0 };
      if (!wav) out.ok = false;
    }
    try {
      const inbound = await bridgeMetaGet(env, 'last_inbound');
      out.last_inbound = inbound ? Number(inbound) : 0;
      out.last_inbound_at = inbound ? fmtCairo(Number(inbound)) : '';
      const fail = await bridgeMetaGet(env, 'wa_fail');
      if (fail) {
        const parsed = JSON.parse(fail);
        out.last_send_failure = { at: fmtCairo(Number(parsed.ts)), status: parsed.status, detail: clip(String(parsed.detail || ''), 160) };
      }
    } catch (err) {
      out.marks = 'unreadable';
    }
    out.dispatch = { repo: !!env.GH_REPO, token: !!env.GH_TOKEN };
    try {
      const rows = await env.DB.prepare(
        "SELECT status, count(*) AS n FROM video_jobs GROUP BY status"
      ).all();
      out.jobs = (rows && rows.results) || [];
    } catch (err) {
      out.jobs = [];
    }
    return bridgeJson(out);
  }

  if (path === 'tts' && method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!body || !body.text) return bridgeJson({ error: 'text required' }, 400);
    const wav = await bridgeTts(env, body.text, body.voice, body.style);
    if (!wav) return bridgeJson({ error: 'tts failed' }, 502);
    return new Response(wav, {
      headers: { 'content-type': 'audio/wav', 'content-length': String(wav.byteLength), 'cache-control': 'no-store' },
    });
  }

  if (path === 'status' && method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT id, prompt, status, note, error, created_at, updated_at FROM video_jobs ORDER BY id DESC LIMIT 10'
    ).all();
    return bridgeJson({ jobs: (rows && rows.results) || [] });
  }

  return bridgeJson({ error: 'unknown bridge route' }, 404);
}
// =============== نهاية جسر الفيديو ===============

// ---------- نقطة الدخول ----------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // جسر الفيديو: /bridge/* بيتعامل قبل أي حاجة تانية
    const bridge = await bridgeRoute(request, url, env);
    if (bridge) return bridge;

    if (request.method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');

      if (mode === 'subscribe' && env.VERIFY_TOKEN && token === env.VERIFY_TOKEN) {
        return new Response(challenge || '', {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      return new Response('forbidden', { status: 403 });
    }

    if (request.method !== 'POST') {
      return new Response('ok', { status: 200 });
    }

    let payload = null;
    try {
      payload = await request.json();
    } catch (err) {
      return new Response('ok', { status: 200 });
    }

    const jobs = [];

    if (payload && payload.object === 'whatsapp_business_account') {
      for (const entry of payload.entry || []) {
        for (const change of (entry && entry.changes) || []) {
          const value = change && change.value;
          if (!value || !Array.isArray(value.messages)) continue;
          for (const msg of value.messages) {
            jobs.push(
              handleWhatsApp(env, msg).catch(async (err) => {
                console.log('WA_HANDLE_ERROR', String(err && err.message));
                try {
                  await waSendText(env, digits(msg && msg.from), 'معلش، حصلت مشكلة عندي في الرسالة دي 🙏 ابعت تاني.');
                } catch (e) {
                  console.log('WA_FALLBACK_FAILED', String(e && e.message));
                }
              })
            );
          }
        }
      }
    }

    if (payload && payload.update_id && env.TELEGRAM_TOKEN) {
      const secret = request.headers.get('x-telegram-bot-api-secret-token');
      if (!env.TELEGRAM_SECRET || secret === env.TELEGRAM_SECRET) {
        jobs.push(
          handleTelegram(env, payload).catch((err) => {
            console.log('TG_HANDLE_ERROR', String(err && err.message));
          })
        );
      } else {
        console.log('TG_BAD_SECRET');
      }
    }

    if (jobs.length) ctx.waitUntil(Promise.all(jobs));

    return new Response('ok', { status: 200 });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      tick(env).catch((err) => {
        console.log('CRON_ERROR', String(err && err.message));
      })
    );
  },
};
