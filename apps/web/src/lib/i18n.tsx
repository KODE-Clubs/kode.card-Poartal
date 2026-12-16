/**
 * THE PORTAL IN TWO LANGUAGES — English and Arabic.
 *
 * How it works, in short: every piece of text on screen is written in the code as its English
 * wording, wrapped in `t(...)`. When the language is Arabic, `t` looks that English wording up in
 * the table below and returns the Arabic. When it is English, or when a line has no Arabic yet,
 * it hands back the English unchanged. That last part matters: a missing translation shows the
 * English sentence rather than a blank space or a key like `nav.dashboard`, so nothing can ever
 * disappear from the screen because somebody forgot a line.
 *
 * Keying the table by the English sentence also means the code stays readable. `t('Sign in')`
 * says what the button says; `t('auth.signin.button')` would not.
 *
 * Arabic is written right to left, but the PAGE keeps its layout. Switching the language sets `lang`
 * on the page and leaves `dir` alone: the sidebar stays on the left, cards and tables stay where they
 * are, and only the writing changes (`rtl.css`: the Arabic font, each text run reading right to left,
 * wider boxes for the longer Arabic words). This was the owner's choice on 28 November 2026, after the
 * first version mirrored the whole screen.
 *
 * The choice is kept in this browser's localStorage, so a person picks their language once.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AR_MESSAGES } from './i18n-messages';

export type Language = 'en' | 'ar';
export const LANGUAGE_KEY = 'kode-language';

/// The Arabic for each English line in the portal. Everything a person can read belongs here.
/// Egyptian office Arabic, not literary Arabic: this is a tool people use at work.
const AR: Record<string, string> = {
  'Staff ID must be exactly 4 digits.': 'رقم الموظف لازم يكون ٤ أرقام بالظبط.',
  // The print queue's selection and download wording, split so the count stays a number.
  'Select all': 'تحديد الكل',
  'selected': 'محدد',
  'Download': 'تنزيل',
  'as one PDF': 'في ملف PDF واحد',
  'Card PDF downloaded.': 'تم تنزيل ملف البطاقة.',
  'cards downloaded in one PDF.': 'بطاقات تم تنزيلها في ملف PDF واحد.',
  // Statuses, queue counters and the dashboard's first metric.
  'Draft': 'مسودة',
  'HR Review': 'مراجعة الموارد البشرية',
  'Marketing Review': 'مراجعة التسويق',
  'Sent to Print': 'أُرسل للطباعة',
  'Returned to you': 'أُعيد إليك',
  'Needs attention': 'يحتاج إلى متابعة',
  'Total requests': 'إجمالي الطلبات',
  'HR review queue': 'قائمة مراجعة الموارد البشرية',
  'Photo queue': 'قائمة الصور',
  'IT card queue': 'قائمة بطاقات تقنية المعلومات',
  'request': 'طلب',
  'requests': 'طلبات',
  'Card progress': 'مسار البطاقة',
  // --- sign-in screen ---
  'Card Portal': 'بوابة الكارنيهات',
  'STAFF CARD OPERATIONS': 'إدارة كارنيهات الموظفين',
  'Welcome back': 'أهلاً بعودتك',
  'Sign in to manage Kode Club staff ID card requests.': 'سجّل الدخول لإدارة طلبات كارنيهات موظفي Kode Club.',
  'Work email': 'بريد العمل',
  'Password': 'كلمة السر',
  'Show password': 'إظهار كلمة السر',
  'Hide password': 'إخفاء كلمة السر',
  'Sign in': 'تسجيل الدخول',
  'Signing in…': 'جارٍ تسجيل الدخول…',
  'Sign-in failed.': 'فشل تسجيل الدخول.',
  'Your account access is managed by the portal administrator.': 'صلاحيات حسابك يديرها مسؤول البوابة.',
  'Loading secure portal…': 'جارٍ فتح البوابة…',

  // --- the shell: navigation, header, footer ---
  'Staff ID cards': 'كارنيهات الموظفين',
  'WORKSPACE': 'مساحة العمل',
  'SYSTEM': 'النظام',
  'Dashboard': 'اللوحة الرئيسية',
  'New request': 'طلب جديد',
  'My requests': 'طلباتي',
  'HR review': 'مراجعة الموارد البشرية',
  'Photo workbench': 'معالجة الصور',
  'Print queue': 'قائمة الطباعة',
  'Archive': 'الأرشيف',
  'Admin console': 'لوحة المسؤول',
  'Settings': 'الإعدادات',
  'Portal': 'البوابة',
  'Open menu': 'فتح القائمة',
  'Close menu': 'إغلاق القائمة',
  'Close navigation': 'إغلاق القائمة',
  'Kode Club staff ID cards': 'كارنيهات موظفي Kode Club',
  'Sign out': 'تسجيل الخروج',
  'Appearance': 'المظهر',
  'Light appearance': 'مظهر فاتح',
  'Dark appearance': 'مظهر داكن',
  'Language': 'اللغة',
  'English': 'English',
  'Arabic': 'العربية',
  'Something not working?': 'في حاجة مش شغالة؟',
  'Send the details straight to the team that looks after this portal.': 'ابعت التفاصيل مباشرة للفريق المسؤول عن البوابة.',
  'Contact support': 'تواصل مع الدعم',
  'Portal connected': 'البوابة متصلة',
  'Need help?': 'محتاج مساعدة؟',
  'KODE CLUB CARD PORTAL': 'بوابة كارنيهات Kode Club',
  'New card request': 'طلب كارنيه جديد',
  'Good morning': 'صباح الخير',
  'Here’s what’s happening with your team’s ID cards today.': 'ده اللي بيحصل في كارنيهات فريقك النهارده.',
  'Department': 'قسم',
  'Dismiss': 'إغلاق',
  'Skip to main content': 'تخطَّ إلى المحتوى الرئيسي',
  'Loading…': 'جارٍ التحميل…',

  // --- page headings and their one-line descriptions ---
  'Enter the employee details and photo, then send the request to HR.': 'اكتب بيانات الموظف وارفع الصورة، وبعدين ابعت الطلب للموارد البشرية.',
  'Follow every request you submitted, from review to printed card.': 'تابع كل طلب بعتّه، من المراجعة لحد طباعة الكارنيه.',
  'Review requests and return them with a clear reason when changes are needed.': 'راجع الطلبات وارجّعها بسبب واضح لو محتاجة تعديل.',
  'Prepare approved staff photos for the final ID card.': 'جهّز صور الموظفين المعتمدة للكارنيه النهائي.',
  'Find the cards you are printing, download them as one PDF, then mark them printed.': 'دوّر على الكارنيهات اللي بتطبعها، نزّلها في ملف PDF واحد، وبعدين علّم إنها اتطبعت.',
  'Search printed cards and rebuild a PDF for an authorized reprint.': 'ابحث في الكارنيهات المطبوعة واعمل ملف PDF تاني لإعادة طباعة معتمدة.',
  'Manage people, workflow settings, and portal activity.': 'إدارة المستخدمين وإعدادات سير العمل ونشاط البوابة.',
  'Your account and portal preferences.': 'حسابك وتفضيلات البوابة.',

  // --- account settings ---
  'Account settings': 'إعدادات الحساب',
  'Your signed-in portal account.': 'الحساب اللي داخل بيه دلوقتي.',
  'Email address': 'البريد الإلكتروني',
  'Department access': 'القسم',
  'No department assigned': 'مفيش قسم محدد',
  'Managed by Admin': 'يديرها المسؤول',
  'Portal language': 'لغة البوابة',
  'Current setting': 'الإعداد الحالي',

  // --- contact support ---
  'Your message goes to the team that looks after this portal.': 'رسالتك بتروح للفريق المسؤول عن البوابة.',
  'Looking up the support address…': 'جارٍ جلب عنوان الدعم…',
  'What went wrong?': 'إيه اللي حصل؟',
  'For example: the print queue will not open the card PDF.': 'مثلاً: قائمة الطباعة مش بتفتح ملف الكارنيه.',
  'Copy address': 'نسخ العنوان',
  'Goes to': 'هتروح إلى',
  'the portal administrator, because no IT address is set': 'مسؤول البوابة، لأن عنوان الـ IT مش متسجّل',
  'Support address copied.': 'تم نسخ عنوان الدعم.',
  'Write the email': 'اكتب الرسالة',
  'Cancel': 'إلغاء',
  'Close': 'إغلاق',
  'Opening your email program…': 'جارٍ فتح برنامج البريد…',
  'Could not look up the support address.': 'تعذّر جلب عنوان الدعم.',
  'Could not copy the address. Please select it and copy it by hand.': 'تعذّر النسخ. حدّد العنوان وانسخه يدويًا.',
  'Your name, your role and the screen you are on are added to the message, so nobody has to ask.': 'اسمك ودورك والشاشة اللي أنت فيها بيتضافوا للرسالة، عشان محدش يسأل.',
  'No support address has been set yet. Ask your portal administrator to fill in the IT address in the Admin console, under the stage addresses.': 'لسه مفيش عنوان دعم متسجّل. اطلب من مسؤول البوابة يضيف عنوان الـ IT في لوحة المسؤول، في عناوين المراحل.',

  // --- the rest of the portal: the queues, the forms and the Admin console ---
  'Employee details': 'بيانات الموظف',
  'Enter the information exactly as it should appear on the card.': 'اكتب البيانات زي ما هتظهر بالظبط على الكارنيه.',
  'Staff ID': 'رقم الموظف',
  'Staff ID must contain numbers only (0-9).': 'رقم الموظف لازم يكون أرقام بس (٠-٩).',
  'e.g. 2050': 'مثال: 2050',
  'First name': 'الاسم الأول',
  'Last name': 'اسم العائلة',
  'Select department': 'اختر القسم',
  'Job title': 'المسمى الوظيفي',
  'Select job title': 'اختر المسمى الوظيفي',
  'Staff level': 'الدرجة الوظيفية',
  'Select level': 'اختر الدرجة',
  'Employee photo': 'صورة الموظف',
  'Choose photo': 'اختر صورة',
  'JPG or PNG, up to 5 MB. Minimum 470 × 500 pixels; crop is 47:50.': 'JPG أو PNG، حتى ٥ ميجابايت. الحد الأدنى ٤٧٠ × ٥٠٠ بكسل، ونسبة القص ٤٧:٥٠.',
  'Fields marked with': 'الحقول المعلّمة بـ',
  'are required': 'مطلوبة',
  'Save draft': 'حفظ كمسودة',
  'Only active departments can be selected for new requests.': 'الأقسام المفعّلة بس هي اللي ممكن تختارها لطلب جديد.',
  'Card preview': 'معاينة الكارنيه',
  'Employee card preview': 'معاينة كارنيه الموظف',
  'Front': 'الوجه',
  'Back': 'الظهر',
  'Close preview': 'إغلاق المعاينة',
  'Preview card': 'معاينة الكارنيه',
  'Edit': 'تعديل',
  'Correct request': 'تصحيح الطلب',
  'Return': 'إرجاع',
  'Send it back to': 'رجّعه إلى',
  'Going back to': 'هيرجع إلى',
  'Say what needs to change, so it can be fixed in one go.': 'اكتب المطلوب تعديله، عشان يتظبط مرة واحدة.',
  'Needs changes': 'محتاج تعديل',
  'Waiting for HR review': 'في انتظار مراجعة الموارد البشرية',
  'Where the work is': 'مكان الطلب دلوقتي',
  'Requests you submitted': 'الطلبات اللي بعتّها',
  'No requests to show yet. Create the first card request.': 'مفيش طلبات لسه. ابدأ بأول طلب كارنيه.',
  'Open request': 'فتح الطلب',
  'View request': 'عرض الطلب',
  'View my requests': 'عرض طلباتي',
  'Open my queue': 'فتح قائمتي',
  'Search requests': 'ابحث في الطلبات',
  'Search requests...': 'ابحث في الطلبات...',
  'Name, staff ID or department': 'الاسم أو رقم الموظف أو القسم',
  'Name or staff ID': 'الاسم أو رقم الموظف',
  'Search cards': 'ابحث في الكارنيهات',
  'Ready to print': 'جاهز للطباعة',
  'Search by name or staff ID, pick the cards you are printing, and download them as one PDF. A wrong name or staff ID can be corrected here before the card is printed.': 'ابحث بالاسم أو رقم الموظف، اختر الكارنيهات اللي بتطبعها، ونزّلها في ملف PDF واحد. أي خطأ في الاسم أو الرقم ينفع يتصحّح هنا قبل الطباعة.',
  'Select every card in this list': 'اختيار كل الكارنيهات في القائمة',
  'Download PDF': 'تنزيل PDF',
  'Mark printed': 'تعليم كمطبوع',
  'Mark selected printed': 'تعليم المحدد كمطبوع',
  'Printed': 'مطبوع',
  'Printed card archive': 'أرشيف الكارنيهات المطبوعة',
  'Search archive': 'ابحث في الأرشيف',
  'Search a printed card. IT can rebuild the PDF for an authorized reprint.': 'ابحث عن كارنيه مطبوع. الـ IT يقدر يعمل الملف تاني لإعادة طباعة معتمدة.',
  'Reprint': 'إعادة طباعة',
  'Original photo': 'الصورة الأصلية',
  'Download original': 'تنزيل الأصلية',
  'Edited photo saved': 'تم حفظ الصورة المعدّلة',
  'Refresh': 'تحديث',
  'Loading the dashboard…': 'جارٍ تحميل اللوحة…',
  'Recent card requests': 'أحدث طلبات الكارنيهات',
  'Live requests available to your role': 'الطلبات المتاحة لدورك',
  'Administrator workspace': 'مساحة عمل المسؤول',
  'Manage the people, workflow routing, and notifications for the portal.': 'إدارة المستخدمين ومسار العمل وإشعارات البوابة.',
  'ADMIN ONLY': 'للمسؤول فقط',
  'Allowed departments': 'الأقسام المسموح بها',
  'ALLOWED DEPARTMENTS': 'الأقسام المسموح بها',
  'Home department only': 'القسم الأساسي بس',
  'inactive': 'غير مفعّل',
  'Portal accounts': 'حسابات البوابة',
  'Add people, set their work role, assign a department, or temporarily disable access.': 'ضيف أشخاص، حدد دورهم، اختر قسمهم، أو أوقف وصولهم مؤقتًا.',
  'Add account': 'إضافة حساب',
  'Edit account': 'تعديل الحساب',
  'Reset password': 'إعادة تعيين كلمة السر',
  'Portal role': 'الدور في البوابة',
  'No department': 'بدون قسم',
  'No accounts are available yet.': 'مفيش حسابات لسه.',
  'Departments': 'الأقسام',
  'Add department': 'إضافة قسم',
  'No departments have been added yet.': 'مفيش أقسام متضافة لسه.',
  'Job titles': 'المسميات الوظيفية',
  'Add job title': 'إضافة مسمى وظيفي',
  'No job titles have been added yet.': 'مفيش مسميات وظيفية متضافة لسه.',
  'Every job title belongs to one department. Coordinators can only choose the titles of the department they pick.': 'كل مسمى وظيفي بيتبع قسم واحد. المنسّق بيختار من مسميات القسم اللي اختاره بس.',
  'Rename': 'إعادة تسمية',
  'Card colours by staff level': 'ألوان الكارنيه حسب الدرجة',
  'The level a coordinator picks decides the printed colours. A card that is already with HR, Marketing or IT keeps the colours it was submitted with.': 'الدرجة اللي بيختارها المنسّق هي اللي بتحدد ألوان الطباعة. والكارنيه اللي خلاص مع الموارد البشرية أو التسويق أو الـ IT بيفضل بألوانه وقت الإرسال.',
  'Front template': 'تصميم الوجه',
  'Back colour': 'لون الظهر',
  'Email delivery': 'إرسال البريد',
  'Notifications and workflow': 'الإشعارات وسير العمل',
  'Each stage has its own address. Leave one empty and that stage gets no email until you fill it in.': 'كل مرحلة ليها عنوانها. لو سبته فاضي، المرحلة دي مش هتوصلها رسائل لحد ما تملاه.',
  'Remind after (hours)': 'التذكير بعد (ساعات)',
  'Changes are included in new portal events.': 'التعديلات بتسري على الأحداث الجديدة.',
  'Workflow status': 'حالة سير العمل',
  'Portal activity and email delivery': 'نشاط البوابة وإرسال البريد',
  'Recent workflow transitions, Admin changes, and notification delivery attempts.': 'آخر تنقلات الطلبات وتعديلات المسؤول ومحاولات إرسال الإشعارات.',
  'No portal activity has been recorded yet.': 'مفيش نشاط مسجّل لسه.',
  'No email has given up. Anything waiting is retried on its own for up to eight attempts.': 'مفيش رسالة اتوقفت. أي رسالة منتظرة بتتحاول تاني لوحدها لحد ٨ محاولات.',
  'Send again': 'إرسال تاني',
  'Send all failed again': 'إعادة إرسال كل الفاشل',
  'No sender address is set, so the workflow falls back to the address configured in n8n.': 'مفيش عنوان مرسِل متسجّل، فبيستخدم العنوان المضبوط في n8n.',
  'notifications are switched off': 'الإشعارات متوقفة',
  'daily reminders are switched off': 'التذكيرات اليومية متوقفة',
  'The stage addresses, the sender and the reminder rules apply to new events. Mail passwords and signing keys live in the deployment environment, never here.': 'عناوين المراحل والمرسِل وقواعد التذكير بتسري على الأحداث الجديدة. وكلمات سر البريد ومفاتيح التوقيع بتفضل في إعدادات النظام، مش هنا.',
  'Data loads from the portal API.': 'البيانات بتيجي من البوابة مباشرة.',
  'Every portal email is queued first, then sent by the worker, so a mail outage delays email but never loses it.': 'كل رسالة بتتسجّل في الطابور الأول وبعدين تتبعت، فلو البريد وقع الرسالة بتتأخر بس عمرها ما بتضيع.',
  'EMPLOYEE': 'الموظف',
  'DEPARTMENT': 'القسم',
  'JOB TITLE': 'المسمى الوظيفي',
  'STATUS': 'الحالة',
  'UPDATED': 'آخر تحديث',
  'PERSON': 'الشخص',
  'ROLE': 'الدور',
  'EMAIL': 'البريد',
  'ACCESS': 'الوصول',
  'IN USE': 'مستخدم',
  'TRIES': 'المحاولات',
  'LAST ERROR': 'آخر خطأ',
  'Check the employee details and the front of the card, then approve, correct, or return with a reason.': 'راجع بيانات الموظف ووجه الكارنيه، وبعدين اعتمد أو صحّح أو رجّع بسبب واضح.',
  'Daily reminder workflow': 'تذكير يومي تلقائي',
  'Department name': 'اسم القسم',
  'Download the original, retouch it if it needs it, upload it back, then send the card on. Retouching is optional: Send works either way, and the card crops the photo to 47:50 itself.': 'نزّل الصورة الأصلية، عدّلها لو محتاجة، ارفعها تاني، وبعدين ابعت الكارنيه. التعديل اختياري: الإرسال شغال في الحالتين، والكارنيه بيقص الصورة على ٤٧:٥٠ لوحده.',
  'Email workflow notifications': 'إشعارات البريد التلقائية',
  'Full name': 'الاسم بالكامل',
  'Follow your staff card requests through each step. A request that comes back can be corrected here and sent on again.': 'تابع طلبات الكارنيهات خطوة بخطوة. والطلب اللي يرجع ينفع يتصحّح هنا ويتبعت تاني.',
  'HR may correct a request instead of returning it': 'الموارد البشرية تقدر تصحّح الطلب بدل ما ترجّعه',
  'IT may correct a card waiting to print': 'الـ IT يقدر يصحّح كارنيه منتظر الطباعة',
  'In progress': 'جارٍ العمل عليه',
  'Moving through the workflow': 'بيتنقل في مراحل العمل',
  'Needs HR review': 'محتاج مراجعة الموارد البشرية',
  'No photos are waiting for Marketing.': 'مفيش صور منتظرة التسويق.',
  'No requests are waiting for HR review.': 'مفيش طلبات منتظرة مراجعة الموارد البشرية.',
  'Public portal URL': 'رابط البوابة',
  'Requests available to your role': 'الطلبات المتاحة لدورك',
  'Sender address · the shared mailbox': 'عنوان المرسِل · البريد المشترك',
  'Validated card files': 'ملفات كارنيهات جاهزة',
  'WF1 event-router webhook path': 'مسار WF1 لتوجيه الأحداث',
  'Waiting for approval': 'في انتظار الاعتماد',
  'You have not submitted any requests yet.': 'لسه مبعتّش أي طلبات.',
  'Email events go to n8n over a signed private route. The card PDF is built inside the portal when IT asks for it, so there is no build workflow to watch. SMTP credentials and signing keys stay in deployment secrets.': 'أحداث البريد بتروح لـ n8n على مسار خاص موقّع. وملف الكارنيه بيتعمل جوه البوابة لما الـ IT يطلبه، فمفيش عملية بناء تتابعها. وبيانات SMTP ومفاتيح التوقيع بتفضل في إعدادات النظام.',

  // IT sends a card back instead of printing it: the last look at the photo, now that there is
  // nobody between HR and the printer.
  'Send back': 'إرجاع',
  'Send back request': 'إرجاع الطلب',
  'Say what is wrong with the card, so it can be fixed in one go.': 'اكتب إيه الغلط في الكارنيه، علشان يتصلّح من أول مرة.',
  'The coordinator': 'المنسّق',
  'HR': 'الموارد البشرية',
  'For a problem with the photo: they can upload a better one.': 'لو المشكلة في الصورة: هو يقدر يرفع صورة أحسن.',
  'For a problem with the details HR approved.': 'لو المشكلة في البيانات اللي الموارد البشرية اعتمدتها.',
};

type Translate = (text: string) => string;

/// The language in use right now, kept outside React as well as inside it.
///
/// Why both: a screen deep in the portal should be able to write `t('Save draft')` without first
/// taking a hook, and a helper that is not a component (a table of column names, a message built
/// in a handler) cannot take one at all. So the provider keeps this variable in step with its own
/// state, and `t` reads it. The provider is what makes the screens redraw when the language
/// changes, and because the shell above them reads the context, the whole tree redraws with it.
let currentLanguage: Language = 'en';

/// Translate one line. Safe to call from anywhere, component or not.
export function t(text: string): string {
  if (currentLanguage !== 'ar' || !text) return text;
  return TABLE[text] ?? fromTemplate(text) ?? (text.includes('\n') ? text.split('\n').map(translateLine).join('\n') : text);
}

/// Everything the portal can say in Arabic: the labels above and the messages in their own file.
const TABLE: Record<string, string> = { ...AR, ...AR_MESSAGES };

/// A key written with `{name}` stands for any text there, so one line covers "Request #12 submitted
/// to HR." and "Request #407 submitted to HR.". Built once, from the keys that contain a brace.
const TEMPLATES = Object.keys(TABLE).filter((key) => /\{[a-z]+\}/.test(key))
  // The line with the most fixed words in it is tried first, so "Request #{id}" cannot swallow a longer sentence.
  .sort((a, b) => b.replace(/\{[a-z]+\}/g, '').length - a.replace(/\{[a-z]+\}/g, '').length)
  .map((key) => {
  const names: string[] = [];
  const pattern = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{([a-z]+)\}/g, (_match, name: string) => { names.push(name); return '(.+?)'; });
  return { regex: new RegExp(`^${pattern}$`), names, arabic: TABLE[key]! };
});

function fromTemplate(text: string): string | undefined {
  for (const template of TEMPLATES) {
    const found = template.regex.exec(text);
    if (!found) continue;
    // The pieces that were carried over are translated too: a status name, a stage name.
    return template.names.reduce((line, name, index) => line.replaceAll(`{${name}}`, translateWord(found[index + 1] ?? '')), template.arabic);
  }
  return undefined;
}

function translateWord(text: string): string {
  return TABLE[text] ?? text;
}

/// One line of a message that came as several: a bullet keeps its dot, the rest is translated.
function translateLine(line: string): string {
  const bullet = line.startsWith('• ') ? '• ' : '';
  const body = bullet ? line.slice(2) : line;
  return bullet + (TABLE[body] ?? fromTemplate(body) ?? body);
}

/// True while the portal is in Arabic, for the few places that need to know.
export function isArabic(): boolean {
  return currentLanguage === 'ar';
}

const LanguageContext = createContext<{ lang: Language; setLang: (lang: Language) => void; t: Translate }>({
  lang: 'en',
  setLang: () => undefined,
  t: (text) => text,
});

function storedLanguage(): Language {
  try { return localStorage.getItem(LANGUAGE_KEY) === 'ar' ? 'ar' : 'en'; }
  catch { return 'en'; }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const stored = storedLanguage();
    currentLanguage = stored;
    return stored;
  });

  // The page carries the language (the font and the text direction in rtl.css follow it, and it
  // makes screen readers speak Arabic); the layout direction stays left to right.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = 'ltr';   // the layout never mirrors; see the note at the top of this file
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    currentLanguage = next;
    setLangState(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* a private window may refuse */ }
  }, []);

  // `t` is the module-level function above; `lang` is in the dependency list so every consumer
  // re-reads its text when the language changes.
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/// `const { t, lang, setLang } = useLanguage();` in any screen.
export function useLanguage() {
  return useContext(LanguageContext);
}

/// Numbers read more naturally in each language's own digits.
/// Returns the live translator, plus the current language and a way to change it.
export function formatNumber(value: number, lang: Language): string {
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB').format(value);
}

/// Dates likewise: 25 November 2026, or ٢٥ نوفمبر ٢٠٢٦.
export function formatDate(value: string | Date, lang: Language): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
