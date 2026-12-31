"use strict";

/*
 * Arabic localization data and language helpers.
 *
 * The page is authored in English; app.js snapshots the original English text
 * of every [data-i18n] element before translating, so this file only needs the
 * Arabic strings. Dynamic values (times, dates, durations) are formatted by
 * app.js according to the active language.
 */

const LANG_KEY = "dawud.lang";

const AR = {
  title: "نوم النبي داود",

  skipToContent: "تخطَّ إلى المحتوى",
  navOverview: "نظرة عامة",
  navModels: "النماذج",
  navCompare: "المقارنة",
  navNotes: "الملاحظات",
  ariaSections: "أقسام الصفحة",
  ariaToTop: "العودة إلى الأعلى",
  glanceHeading: "الليلة في لمحة",
  glanceSub: "أهم الأوقات في هذه الليلة، من المغرب إلى الفجر.",

  brand: "نوم النبي داود",
  tagline: "مخطط للنوم وقيام الليل مبني على حديث صلاة داود عليه السلام",

  settingsHeading: "الموقع وإعدادات التخطيط",
  statusLoading: "جارٍ التحميل…",
  countryLabel: "الدولة / الإقليم",
  cityLabel: "المدينة",
  citySearchPlaceholder: "ابحث عن مدينة…",
  ariaShowCities: "عرض المدن",
  cityNoMatches: "لا توجد مدن مطابقة",
  cityMoreHint: "يتم عرض أول {shown} من أصل {total} مدينة — تابع الكتابة لتضييق القائمة.",
  methodLabel: "طريقة الحساب",
  nightStarting: "بداية الليلة",
  mosqueTravel: "الانتقال إلى المسجد",
  sleepPlanning: "تخطيط النوم",
  fallAsleep: "مدة الدخول في النوم",
  cycleLabel: "دورة النوم",
  unitMin: "دقيقة",
  fetch: "جلب مواقيت الصلاة",
  reset: "إعادة الضبط",
  prayerRoutine: "ترتيب الصلاة",
  placeLabel: "المكان",
  prayerLabel: "الصلاة",
  iqamaLabel: "الإقامة",
  home: "المنزل",
  mosque: "المسجد",
  maghrib: "المغرب",
  isha: "العشاء",

  prayerTimes: "مواقيت الصلاة",
  legend: "المفتاح",
  kindSleep: "نوم",
  kindPrayer: "صلاة / قيام",
  kindAwake: "يقظة",
  kindTravel: "تنقّل",
  kindWait: "انتظار الإقامة",
  kindCycle: "دورة نوم",

  modelsHeading: "النماذج السبعة",
  modelsIntro:
    "كل نموذج يطبّق نسب الحديث بطريقة مختلفة. مرّر المؤشر فوق أي جزء لرؤية وقته ومدته بدقة. استخدم − / + لتكبير المخطط الزمني، أو Ctrl مع التمرير فوقه، أو انقر عليه نقرًا مزدوجًا لتبديل التكبير.",

  ariaExport: "تصدير التقرير",
  exportPng: "تصدير PNG",
  exportPdf: "PDF",
  exportPngTitle: "تنزيل التقرير الشهري للنموذج المحدد كصورة PNG",
  exportPdfTitle: "طباعة التقرير الشهري للنموذج المحدد أو حفظه بصيغة PDF",
  exportPngDone: "تم تنزيل صورة PNG.",
  exportFailed: "تعذر إنشاء الصورة. حاول مرة أخرى.",
  printGeneratedBy: "أُنشئ بواسطة نوم النبي داود",

  exportMonthLabel: "الشهر",
  exportModelLabel: "النموذج",
  exportMonthAria: "شهر التقرير",
  exportModelAria: "نموذج التقرير",
  monthlyHeading: "التقرير الشهري",
  monthlyIntro:
    "اختر الشهر والنموذج أعلاه، ثم صدّر PNG أو اطبع/احفظ PDF. اختر شهرًا لمعاينة التقرير هنا.",
  monthlyBusy: "جارٍ تحميل التقرير الشهري…",
  monthlyDone: "التقرير الشهري جاهز لـ {count} ليلة.",
  monthlyPartial: "تم تحميل {ok} من {total} ليلة؛ تعذر تحميل {failed}.",
  monthlyNightsAnalyzed: "الليالي المحللة",
  monthlyAvgSleep: "متوسط النوم",
  monthlyTotalSleep: "إجمالي النوم",
  monthlyAvgQiyam: "متوسط القيام",
  monthlyTotalQiyam: "إجمالي القيام",
  monthlyAvgAwake: "متوسط اليقظة بعد العشاء",
  monthlyWarningTitle: "تعذر تحميل بعض الليالي",
  monthlyChartTitle: "إجمالي النوم حسب الليلة",
  monthlyChartSub: "{model} — إجمالي النوم في كل ليلة",
  monthlyChartEmpty: "لا توجد ليالٍ ناجحة لرسم المخطط.",
  monthlyDailyHeading: "الجدول اليومي",
  monthlyDate: "التاريخ",
  monthlyFailedNight: "تعذر تحميل هذه الليلة",
  monthlyFootNote: "التقرير الشهري محسوب بإعدادات الموقع والطريقة والنوم الحالية.",
  monthlyPngDone: "تم تنزيل التقرير الشهري PNG.",
  monthlyPdfPreparing: "تم تجهيز التقرير الشهري للطباعة.",

  compareHeading: "مقارنة المواقع",
  compareIntro:
    "احسب النماذج السبعة لكل مدينة من خمس مدن كحد أقصى، بنفس التاريخ والطريقة وإعدادات الصلاة والنوم المختارة أعلاه.",
  compareUse: "تضمين",
  compareCountry: "الدولة / الإقليم",
  compareCity: "المدينة",
  compareChooseCountry: "اختر الدولة",
  compareRun: "مقارنة المواقع",
  compareUseCurrent: "استخدم الموقع الحالي",
  compareBusy: "جارٍ جلب مواقع المقارنة…",
  compareNone: "حدِّد موقعًا واحدًا على الأقل للمقارنة.",
  compareIncomplete: "أكمل الدولة والمدينة لكل صف محدد.",
  compareLoadingCities: "انتظر انتهاء تحميل قائمة المدن.",
  compareDone: "تمت مقارنة {count} موقع.",
  comparePartial: "تمت مقارنة {ok} من {total} موقع؛ تعذر جلب {failed}.",
  compareStale: "تغيّرت الإعدادات. أعد تشغيل المقارنة لتحديث النتائج.",
  compareCurrentAdded: "تمت إضافة الموقع الحالي إلى المقارنة.",
  compareCurrentExists: "الموقع الحالي مضاف بالفعل إلى المقارنة.",
  compareCurrentFull: "كل الصفوف الخمسة مستخدمة. اختر «اختر الدولة» في أحد الصفوف لتفريغه أولًا.",
  compareCitiesFailed: "تعذر تحميل مدن هذه الدولة.",
  compareNoCities: "لا توجد مدن متاحة لهذا الإقليم. اختر دولة أخرى.",
  compareModel: "النموذج",
  compareLocation: "الموقع",
  compareMaghrib: "المغرب",
  compareIsha: "العشاء",
  compareFajr: "الفجر",
  compareNight: "طول الليلة",
  compareSleep: "إجمالي النوم",
  compareQiyam: "القيام",
  compareWake: "الاستيقاظ",
  compareSleepAgain: "النوم مجددًا",
  compareAwake: "اليقظة بعد العشاء",
  compareChartTitle: "المقارنة في لمحة",
  compareChartSub: "{metric} لكل موقع عبر النماذج السبعة.",
  compareChartMetricGroup: "المؤشر المعروض في المخطط",
  compareChartLegend: "المواقع في المخطط",
  compareChartScrollAria: "مخطط خطي للمقارنة. اسحب أفقيًا لعرض النماذج السبعة.",
  compareChartSvgTitle: "مقارنة عبر النماذج السبعة",
  compareChartSvgDesc: "تعرض الخطوط الملوّنة {metric} لكل موقع عبر النماذج السبعة.",
  compareScrollHint: "اسحب المخطط أو الجدول أفقيًا لعرض كل العناصر.",

  retry: "إعادة المحاولة",
  statusFailed: "تعذر إكمال العملية.",

  footerHeading: "ملاحظات وحديث",
  footerSub: "السياق والمصادر والفروق بين طرق حساب المواقيت.",

  hadith:
    "قَالَ رَسُولُ اللَّهِ ﷺ: «أَحَبُّ الصَّلَاةِ إِلَى اللَّهِ صَلَاةُ دَاوُدَ عَلَيْهِ السَّلَامُ، وَأَحَبُّ الصِّيَامِ إِلَى اللَّهِ صِيَامُ دَاوُدَ، كَانَ يَنَامُ نِصْفَ اللَّيْلِ، وَيَقُومُ ثُلُثَهُ، وَيَنَامُ سُدُسَهُ، وَيَصُومُ يَوْمًا وَيُفْطِرُ يَوْمًا».",

  note1Title: "كيف تُقاس الليلة",
  note1Text:
    "تبدأ الليلة من المغرب إلى فجر اليوم التالي. تستخدم النماذج 1–6 هذا النطاق الكامل لتحديد نقاط النصف والثلث والسدس. أما النموذج 7 فيعيد بدء العد عند انتهاء صلاة العشاء نفسها، لذا تنطبق نسبه على ما تبقى من الليلة فقط.",

  note2Title: "لماذا سبعة نماذج",
  note2Text:
    "لا يوجد جدول حسابي واحد يناسب كل بيت. بعض النماذج تخصم وقت الصلاة والانتقال، وبعضها يحتسب فترة المغرب–العشاء ضمن القيام، ونموذج واحد يخطط حول دورات نوم ثابتة. هذه النماذج أدوات تخطيط للمقارنة، وليست أحكامًا شرعية متنافسة.",

  note3Title: "مواقيت الصلاة والطريقة",
  note3Text:
    "تأتي المواقيت من واجهة AlAdhan API باستخدام طريقة الحساب التي تختارها. تختلف الطرق فعليًا ببضع دقائق، وقد يختلف مسجدك المحلي مرة أخرى. تحقق دائمًا من جدول مواقيت مسجدك قبل الاعتماد على أي جدول.",

  note4Title: "الفرق بين طرق الحساب",
  tableMethod: "الطريقة",
  tableFajr: "الفجر",
  tableIsha: "العشاء",
  tableUse: "الاستخدام الشائع",
  methodsExplain:
    "زاوية الفجر الأكبر تضع الشمس أبعد تحت الأفق، مما يجعل الفجر <em>أبكر</em>. وزاوية العشاء الأكبر تجعل العشاء <em>أكثر تأخرًا</em>. أما طريقة أم القرى وطريقة الخليج فتثبتان العشاء عند 90 دقيقة بعد المغرب. الظهر والعصر حسابان شمسيان وهما متطابقان تقريبًا في هذه الإعدادات؛ ويستخدم التطبيق معامل ظل العصر الشافعي الافتراضي في الواجهة. في خطوط العرض العالية، حيث قد لا تصل الشمس إلى الزاوية المطلوبة، تعتمد المواقيت على قاعدة خطوط العرض العالية وقد تتباين أكثر بكثير.",

  note5Title: "المصادر",
  sourcesHadith: "الحديث:",
  sourcesBukhari: "صحيح البخاري 1131",
  sourcesPrayer: "مواقيت الصلاة:",
  sourcesApi: "واجهة AlAdhan",
  sourcesCities: "بيانات الدول والمدن:",
  sourcesCitiesName: "قاعدة بيانات countries-states-cities-database",
  sourcesOdbL: "رخصة ODbL 1.0",
  sourcesProject: "المشروع:",

  note6Title: "إخلاء المسؤولية",
  note6Text:
    "هذا المخطط أداة تنظيم شخصية. وهو ليس حكمًا شرعيًا، ولا يغني عن استشارة عالم أو مسجدك المحلي. أطوال دورات النوم تقديرية؛ والدورات الحقيقية تختلف.",

  ariaGlance: "الليلة في لمحة",
  ariaLegend: "مفتاح المخطط الزمني",
};

const AR_METHODS = {
  1: {
    short: "كراتشي",
    name: "جامعة العلوم الإسلامية، كراتشي",
    info: "شائعة في باكستان وأجزاء من جنوب آسيا.",
    region: "باكستان، جنوب آسيا",
  },
  2: {
    short: "ISNA",
    name: "الجمعية الإسلامية لأمريكا الشمالية",
    info: "شائعة لدى كثير من المجتمعات المسلمة في أمريكا الشمالية.",
    region: "أمريكا الشمالية",
  },
  3: {
    short: "رابطة العالم",
    name: "رابطة العالم الإسلامي",
    info: "واسعة الاستخدام دوليًا، بما في ذلك مجتمعات كثيرة في أوروبا.",
    region: "أوروبا، العالم",
  },
  4: {
    short: "أم القرى",
    name: "جامعة أم القرى، مكة المكرمة",
    info: "شائعة في السعودية وتستخدم اصطلاحات أم القرى.",
    region: "السعودية",
  },
  5: {
    short: "مصر",
    name: "الهيئة المصرية العامة للمساحة",
    info: "شائعة في مصر. قد تختلف المواقيت ببضع دقائق عن جدول مسجدك المحلي.",
    region: "مصر، أفريقيا",
  },
  8: {
    short: "الخليج",
    name: "منطقة الخليج",
    info: "معاملات حساب شائعة في أجزاء من منطقة الخليج.",
    region: "دول الخليج",
  },
};

const AR_PRAYERS = {
  Fajr: "الفجر",
  Sunrise: "الشروق",
  Dhuhr: "الظهر",
  Asr: "العصر",
  Maghrib: "المغرب",
  Isha: "العشاء",
};

const EN_KINDS = {
  sleep: "Sleep",
  prayer: "Prayer / Qiyam",
  awake: "Awake",
  travel: "Travel",
  wait: "Wait for iqama",
  cycle: "Sleep cycle",
  custom: "Custom",
};

const AR_KINDS = {
  sleep: "نوم",
  prayer: "صلاة / قيام",
  awake: "يقظة",
  travel: "تنقّل",
  wait: "انتظار الإقامة",
  cycle: "دورة نوم",
  custom: "مخصص",
};

const AR_SEGMENTS = {
  Sleep: "نوم",
  "Prayer / Qiyam": "صلاة / قيام",
  "Final sleep": "نوم أخير",
  "Second sleep": "نوم ثانٍ",
  "Sleep after Isha": "نوم بعد العشاء",
  "Prepare / fall asleep": "استعداد / الدخول في النوم",
  "Awake / prayer routine": "يقظة / ترتيب الصلاة",
  "Qiyam until Isha": "قيام حتى العشاء",
  "Remaining Qiyam": "بقية القيام",
  "Travel home after Isha": "العودة إلى المنزل بعد العشاء",
  "Travel to Maghrib": "الانتقال إلى المغرب",
  "Travel to Isha": "الانتقال إلى العشاء",
  "Maghrib prayer": "صلاة المغرب",
  "Isha prayer": "صلاة العشاء",
  "Travel home": "العودة إلى المنزل",
  "Wait for iqama": "انتظار الإقامة",
  "Final sleep cycle": "دورة النوم الأخيرة",
};

const AR_MODEL_NAMES = [
  "النسب الدقيقة للحديث",
  "النوم بعد العشاء",
  "خطة النسب بعد العشاء",
  "تعويض وقت الصلاة",
  "احتساب القيام من المغرب إلى العشاء",
  "خطة دورات النوم",
  "الليلة بعد صلاة العشاء (من نهاية العشاء إلى الفجر)",
];

const AR_MODEL_DESCRIPTIONS = [
  "تُقسَّم ليلة المغرب → الفجر كاملة مباشرة إلى نصف نوم، وثلث صلاة، وسدس نوم.",
  "لا تزال حدود الحديث تستخدم ليلة المغرب → الفجر كاملة. تُعرض صلاة العشاء منفصلة؛ ويُحتسب العودة من المسجد ومهلة الدخول في النوم كوقت يقظة بعد العشاء قبل النوم.",
  "انتظر حتى ينتهي ترتيب العشاء ويُقدَّر أنك نمت، ثم اقسم الوقت المتبقي حتى الفجر إلى نصف نوم، وثلث صلاة، وسدس نوم.",
  "اعتبر صلاة المغرب والعشاء والانتقال إلى المسجد وقت يقظة حقيقيًا. يُضاف النوم المفقود من النصف الأول النظري إلى آخر فترة نوم إذا كان هناك متسع كافٍ.",
  "احسب الفترة المنقضية من المغرب إلى نهاية صلاة العشاء ضمن هدف الثلث للقيام. نم بعد الترتيب، ولا تستيقظ لاحقًا إلا إذا كان هذا القدر أقل من ثلث الليلة.",
  (model, plan) =>
    `يستخدم دورة تخطيط قابلة للتعديل مدتها ${plan.settings.sleepCycle} دقيقة. تُوضع الدورات الكاملة حول فترة القيام.`,
  "تبدأ ساعة النسب عند انتهاء صلاة العشاء نفسها، سواء صُلِّيت في المنزل أو في المسجد. وإذا كانت في المسجد، تحدث العودة إلى المنزل بعد نقطة البداية وتُحتسب وقت يقظة/تنقّل بعد العشاء.",
];

const AR_MODEL_NOTES = [
  () => "نموذج رياضي خالص للنسب. لا يخصم وقت المغرب أو العشاء أو الانتقال.",

  (model, plan, f) =>
    `تنتهي صلاة العشاء في ${f.time(plan.routines.isha.prayer_end)}. تصبح جاهزًا بعد انتهاء الترتيب في ${f.time(plan.meta.readyAfterIsha)}. وقت النوم المتوقع ${f.time(plan.meta.estimatedAsleep)}.`,

  () =>
    "يطبّق هذا النموذج النسب على نافذة النوم العملية المتبقية بدلًا من ليلة المغرب → الفجر كاملة.",

  (model, plan, f) => {
    const core = plan.core;
    let firstHalfActual = 0;
    for (const seg of model.segments || []) {
      if (seg.kind !== "sleep") continue;
      const start = Math.max(seg.start, core.maghrib);
      const end = Math.min(seg.end, core.wake);
      if (end > start) firstHalfActual += end - start;
    }
    const lost = Math.max(core.half - firstHalfActual, 0);
    const secondSleep = Math.max(core.fajr - model.sleep_again, 0);
    const recovered = Math.max(secondSleep - core.sixth, 0);
    const unrecovered = Math.max(lost - recovered, 0);

    let text = `النوم المفقود من النصف الأول بسبب الصلاة/الانتقال: ${f.dur(lost)}. تم تعويضه لاحقًا: ${f.dur(recovered)}.`;
    if (unrecovered > 0) text += ` غير معوَّض: ${f.dur(unrecovered)}.`;
    return text;
  },

  (model, plan, f) => {
    const core = plan.core;
    const preEnd = Math.min(plan.routines.isha.prayer_end, core.fajr);
    const pre = Math.max(preEnd - core.maghrib, 0);
    const credited = Math.min(pre, core.third);
    const remaining = Math.max(core.third - credited, 0);
    const actualLater = Math.max(model.qiyam - credited, 0);
    const shortfall = Math.max(remaining - actualLater, 0);

    let text =
      `الهدف: الثلث = ${f.dur(core.third)}. ` +
      `من المغرب إلى نهاية صلاة العشاء = ${f.dur(pre)}. ` +
      `ما تبقى من القيام لاحقًا = ${f.dur(remaining)}.`;
    if (shortfall > 0) text += ` يترك التوقيت نقصًا قدره ${f.dur(shortfall)}.`;
    if (remaining === 0) text += " لا حاجة للاستيقاظ لاحقًا في نموذج التخطيط هذا.";
    return text;
  },

  (model, plan) => {
    const cycleMs = Math.max(plan.settings.sleepCycle, 1) * 60000;
    let first = 0;
    let final = 0;
    for (const seg of model.segments || []) {
      if (seg.kind !== "cycle") continue;
      const count = Math.max(Math.round((seg.end - seg.start) / cycleMs), 1);
      if (seg.end === plan.core.fajr && seg.start === model.sleep_again) final += count;
      else first += count;
    }
    return `خطة تقريبية: الدورات الأولى = ${first}، والدورة الأخيرة = ${final}. تختلف دورات النوم الحقيقية؛ وطول الدورة المختار مجرد مساعدة للتخطيط.`;
  },

  (model, plan, f) =>
    `ليلة ما بعد صلاة العشاء = ${f.dur(model.night_length)}. النصف = ${f.dur(model.night_half)}، والثلث = ${f.dur(model.night_third)}، والسدس = ${f.dur(model.night_sixth)}.`,
];

const AR_ERRORS = {
  "Choose both a country and a city.": "اختر الدولة والمدينة.",
  "Month must be in YYYY-MM format.": "يجب أن يكون الشهر بصيغة YYYY-MM.",
  "Travel time cannot be negative.": "لا يمكن أن يكون زمن الانتقال سالبًا.",
  "Maghrib prayer duration must be 5–15 minutes.": "يجب أن تكون مدة صلاة المغرب بين 5 و15 دقيقة.",
  "Isha prayer duration must be 5–15 minutes.": "يجب أن تكون مدة صلاة العشاء بين 5 و15 دقيقة.",
  "Iqama delay cannot be negative.": "لا يمكن أن يكون تأخير الإقامة سالبًا.",
  "Fall-asleep time cannot be negative.": "لا يمكن أن تكون مدة الدخول في النوم سالبة.",
  "Sleep-cycle length must be 60–120 minutes.": "يجب أن يكون طول دورة النوم بين 60 و120 دقيقة.",
  "Request body too large.": "حجم الطلب كبير جدًا.",
  "Invalid JSON body.": "صيغة الطلب غير صحيحة.",
  "Unknown API endpoint.": "نقطة واجهة API غير معروفة.",
  "Could not load cities.": "تعذر تحميل المدن.",
  "No cities are available for this territory. Choose another country.":
    "لا توجد مدن متاحة لهذا الإقليم. اختر دولة أخرى.",
  "Could not load app metadata.": "تعذر تحميل بيانات التطبيق.",
  "The request timed out. Please try again.": "انتهت مهلة الطلب. حاول مرة أخرى.",
  "Could not reach the local server. Make sure it is running and try again.":
    "تعذر الوصول إلى الخادم المحلي. تأكد من تشغيله ثم حاول مرة أخرى.",
  "Unexpected response from the local server. Please try again.":
    "استجابة غير متوقعة من الخادم المحلي. حاول مرة أخرى.",
  "Unknown calculation method.": "طريقة الحساب غير معروفة.",
  "Each comparison location must be unique.": "يجب أن يكون كل موقع في المقارنة مختلفًا عن الآخر.",
  "Prayer-time service timed out. Please try again.":
    "انتهت مهلة خدمة مواقيت الصلاة. حاول مرة أخرى.",
  "Could not reach the prayer-time service. Check your internet connection and try again.":
    "تعذر الوصول إلى خدمة مواقيت الصلاة. تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.",
  "Prayer-time service is rate limiting requests. Please wait a moment and try again.":
    "خدمة مواقيت الصلاة ترفض الطلبات المتكررة مؤقتًا. انتظر قليلًا ثم حاول مرة أخرى.",
  "Unexpected response from the prayer-time service. Please try again.":
    "استجابة غير متوقعة من خدمة مواقيت الصلاة. حاول مرة أخرى.",
  "Prayer times were not found for this city and date. Try another city or check the spelling.":
    "لم يتم العثور على مواقيت لهذه المدينة وهذا التاريخ. جرّب مدينة أخرى أو تحقق من الاسم.",
  "Could not load prayer times. Please try again.":
    "تعذر تحميل مواقيت الصلاة. حاول مرة أخرى.",
  "Choose at least one country and city.": "اختر موقعًا واحدًا على الأقل.",
  "You can compare up to 5 locations at a time.": "يمكنك مقارنة 5 مواقع كحد أقصى في المرة الواحدة.",
};

function readStoredLang() {
  try {
    const value = localStorage.getItem(LANG_KEY);
    if (value === "en" || value === "ar") return value;
    localStorage.setItem(LANG_KEY, "ar");
    return "ar";
  } catch {
    return "ar";
  }
}

let LANG = readStoredLang();

function setLang(lang) {
  LANG = lang === "en" ? "en" : "ar";
  try {
    localStorage.setItem(LANG_KEY, LANG);
  } catch {
    /* storage may be unavailable */
  }
}

function isRTL() {
  return LANG === "ar";
}

function tr(english, arabic) {
  return LANG === "ar" ? arabic : english;
}

function kindLabel(kind) {
  return LANG === "ar" ? AR_KINDS[kind] || kind : EN_KINDS[kind] || kind;
}

function prayerLabel(key, fallback) {
  return LANG === "ar" ? AR_PRAYERS[key] || fallback : fallback;
}

function cycleWord(count) {
  if (count === 1) return "دورة واحدة";
  if (count === 2) return "دورتان";
  if (count >= 3 && count <= 10) return `${count} دورات`;
  return `${count} دورة`;
}

function segmentLabel(name) {
  if (LANG !== "ar") return name;
  if (AR_SEGMENTS[name]) return AR_SEGMENTS[name];
  const match = /^Sleep \((\d+) cycles?\)$/.exec(name);
  if (match) return `نوم (${cycleWord(Number(match[1]))})`;
  return name;
}

function translateError(message) {
  if (LANG !== "ar" || !message) return message;
  if (AR_ERRORS[message]) return AR_ERRORS[message];

  const failed = /^Request failed \((\d+)\)\.$/.exec(message);
  if (failed) return `فشل الطلب (${failed[1]}).`;

  if (/^Prayer-time service is temporarily unavailable \(HTTP \d+\)\./.test(message)) {
    return "خدمة مواقيت الصلاة غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.";
  }

  if (message.startsWith("Could not load prayer times:")) {
    return "تعذر تحميل مواقيت الصلاة. تحقق من اتصالك ثم حاول مجددًا.";
  }

  return message;
}
