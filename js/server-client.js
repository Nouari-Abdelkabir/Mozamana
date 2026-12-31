/**
 * عميل الخادم والتخزين المحلي للهاتف (APK)
 * Miqat - Server & Mobile Storage Client
 */

const SERVER_BASE_URL = window.location.origin;

// الكشف التلقائي: هل التطبيق يعمل داخل APK (Capacitor) أو بدون خادم Python؟
const IS_MOBILE_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform()) || 
                      window.location.protocol === 'file:' || 
                      window.location.hostname.includes('github.io');

// مفتاح التخزين المنظم في ذاكرة الهاتف
function getStorageKey(mushafId, reciterId, surahPadded) {
    return `mozamana_align_${mushafId}_${reciterId}_${surahPadded}`;
}

// ============================================================
// 1. جلب توقيتات موجودة
// ============================================================
async function fetchAlignment(surahNum, mushafId, reciterId) {
    const surahPadded = String(surahNum).padStart(3, '0');

    // 📱 وضع الهاتف (APK): الجلب من الذاكرة المحلية أولاً ثم من الملفات المدمجة
    if (IS_MOBILE_APP) {
        const key = getStorageKey(mushafId, reciterId, surahPadded);
        const localData = localStorage.getItem(key);

        if (localData) {
            try {
                return { status: 'found', data: JSON.parse(localData), source: 'localStorage' };
            } catch (e) {
                console.error('خطأ في قراءة البيانات المحلية:', e);
            }
        }

        // إذا لم يعدّلها المستخدم بعد، ابحث في مجلد alignments المدمج مع التطبيق
        try {
            const embeddedUrl = `alignments/${mushafId}/${reciterId}/${surahPadded}.json`;
            const response = await fetch(embeddedUrl);
            if (response.ok) {
                const data = await response.json();
                return { status: 'found', data: data, source: 'embedded' };
            }
        } catch (e) {}

        return { status: 'not_found', message: 'لا توجد توقيتات محفوظة' };
    }

    // 💻 وضع الحاسوب (Python Server)
    const url = `${SERVER_BASE_URL}/api/alignment/${mushafId}/${reciterId}/${surahPadded}`;
    try {
        const response = await fetch(url);
        const text = await response.text();
        return JSON.parse(text);
    } catch (error) {
        return { status: 'error', message: error.message };
    }
}

// ============================================================
// تتبع مراحل الحفظ الثلاث لكل سورة (33%, 66%, 100%)
// ============================================================

const SavedMilestones = {};

// دالة مساعدة لكتابة الملف الفعلي في مجلد Documents/Mozamana/alignments/... بدون فتح نافذة المشاركة
async function writeSilentToPhoneFolder(surahNum, mushafId, reciterId, alignmentData) {
    if (!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) return false;

    try {
        const { Filesystem } = window.Capacitor.Plugins;
        const surahPadded = String(surahNum).padStart(3, '0');
        const fullPath = `Mozamana/alignments/${mushafId}/${reciterId}/${surahPadded}.json`;
        const json = JSON.stringify(alignmentData, null, 2);

        await Filesystem.writeFile({
            path: fullPath,
            data: json,
            directory: 'DOCUMENTS',
            encoding: 'utf8',
            recursive: true
        });

        // تذكر أن مجلد الحفظ مفعّل تلقائياً لباقي السور
        localStorage.setItem('mozamana_auto_folder_enabled', 'true');
        console.log(`📂 تم الحفظ التلقائي في المجلد: Documents/${fullPath}`);
        return true;
    } catch (e) {
        console.warn('تعذر الحفظ الصامت في المجلد:', e);
        return false;
    }
}

// ============================================================
// 2. حفظ توقيتات (ذكي على 3 مراحل + تلقائي في مجلد الهاتف)
// ============================================================
async function saveAlignment(surahNum, mushafId, reciterId, alignmentData, isManual = false) {
    const surahPadded = String(surahNum).padStart(3, '0');
    alignmentData.updated_at = new Date().toISOString();

    if (IS_MOBILE_APP) {
        const key = getStorageKey(mushafId, reciterId, surahPadded);

        // حساب نسبة التقدم في السورة (من 0 إلى 1)
        const ayahs = alignmentData.ayahs || [];
        const fixedCount = ayahs.filter(a => a.fixed === true).length;
        const progress = ayahs.length > 0 ? (fixedCount / ayahs.length) : 0;

        // تحديد المرحلة الحالية (1 = الثلث الأول، 2 = الثلث الثاني، 3 = الاكتمال)
        let stage = 0;
        if (progress >= 0.99) stage = 3;
        else if (progress >= 0.66) stage = 2;
        else if (progress >= 0.33) stage = 1;

        const milestoneKey = `${mushafId}_${reciterId}_${surahPadded}`;
        const lastSavedStage = SavedMilestones[milestoneKey] || 0;

        // إذا لم يكن حفظاً يدوياً ولم نصل لمرحلة جديدة (33% / 66% / 100%)، نؤجل الكتابة لتخفيف الحمل
         if (!isManual && stage <= lastSavedStage) {
            return { status: 'saved', skipped: true, message: 'بانتظار المرحلة التالية للحفظ' };
        }

        try {
            // 1. الحفظ في ذاكرة التطبيق الداخلية
            localStorage.setItem(key, JSON.stringify(alignmentData));
            if (stage > lastSavedStage) {
                SavedMilestones[milestoneKey] = stage;
            }

            // 2. إذا كان الحفظ في مجلد الهاتف مفعلاً مسبقاً، اكتب الملف تلقائياً في مساره
            const autoFolder = localStorage.getItem('mozamana_auto_folder_enabled') === 'true';
            if (autoFolder || isManual) {
                await writeSilentToPhoneFolder(surahNum, mushafId, reciterId, alignmentData);
            }

            return {
                status: 'saved',
                path: `Documents/Mozamana/alignments/${mushafId}/${reciterId}/${surahPadded}.json`
            };
        } catch (error) {
            return { status: 'error', message: error.message };
        }
    }

    // وضع الحاسوب (Python Server)
    const url = `${SERVER_BASE_URL}/api/alignment/${mushafId}/${reciterId}/${surahPadded}`;
    try {
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(alignmentData)
        });
        if (!response.ok) return { status: 'error', message: `HTTP ${response.status}` };
        return await response.json();
    } catch (error) {
        return { status: 'error', message: error.message };
    }
}

// ============================================================
// 3. قائمة التوقيتات المتاحة
// ============================================================
async function listAlignments() {
    if (IS_MOBILE_APP) {
        const items = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('mozamana_align_')) {
                try {
                    const data = JSON.parse(localStorage.getItem(key));
                    items.push({
                        mushaf_id: data.mushaf_id,
                        reciter_id: data.reciter_id,
                        surah_id: data.surah_id,
                        updated_at: data.updated_at
                    });
                } catch (e) {}
            }
        }
        return { total: items.length, items };
    }

    const url = `${SERVER_BASE_URL}/api/alignment-list`;
    try {
        const response = await fetch(url);
        return await response.json();
    } catch (error) {
        return { total: 0, items: [] };
    }
}

// ============================================================
// 4. تصدير وحفظ الملف الفعلي في الهاتف (JSON)
// ============================================================
async function exportAlignment(surahNum, mushafId, reciterId) {
    const result = await fetchAlignment(surahNum, mushafId, reciterId);
    if (result.status !== 'found') {
        return { status: 'error', message: 'لا توجد توقيتات' };
    }

    // داخل دالة exportAlignment في js/server-client.js:
    const surahPadded = String(surahNum).padStart(3, '0');
    const fileName = `${surahPadded}.json`; // ✅ ينزل باسم 002.json مباشرة بدون أي حروف غريبة

    const json = JSON.stringify(result.data, null, 2);

    // 📱 إذا كان داخل تطبيق Capacitor APK: احفظ الملف في مجلد Documents وافتح المشاركة
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) {
        try {
            const { Filesystem, Share } = window.Capacitor.Plugins;
            const folderPath = `Mozamana/alignments/${mushafId}/${reciterId}`;
            const fullPath = `${folderPath}/${surahPadded}.json`;

            // كتابة الملف فعلياً في ذاكرة الهاتف (مجلد Documents)
            const writeResult = await Filesystem.writeFile({
                path: fullPath,
                data: json,
                directory: 'DOCUMENTS',
                encoding: 'utf8',
                recursive: true
            });

            // فتح نافذة مشاركة الأندرويد لتمكينك من إرساله أو حفظه في أي مكان
            if (Share) {
                await Share.share({
                    title: fileName,
                    url: writeResult.uri,
                    dialogTitle: 'حفظ أو مشاركة ملف التوقيتات'
                });
            }

            return { status: 'exported', path: fullPath };
        } catch (err) {
            console.error('خطأ في حفظ الملف على الأندرويد:', err);
        }
    }

    // المتصفح العادي (حاسوب أو هاتف)
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);

    return { status: 'exported' };
}

// ============================================================
// 5. استيراد JSON
// ============================================================
async function importAlignment(jsonFile) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const data = JSON.parse(e.target.result);
                if (!data.mushaf_id || !data.reciter_id || !data.surah_id) {
                    resolve({ status: 'error', message: 'الملف غير صالح' });
                    return;
                }
                const result = await saveAlignment(data.surah_id, data.mushaf_id, data.reciter_id, data);
                resolve(result);
            } catch (error) {
                resolve({ status: 'error', message: error.message });
            }
        };
        reader.readAsText(jsonFile);
    });
}

// ============================================================
// 6. تحقق من رابط صوت
// ============================================================
async function verifyAudioUrl(url) {
    try {
        const response = await fetch(url, { method: 'HEAD' });
        return response.ok ? { status: 'ok' } : { status: 'error', message: `HTTP ${response.status}` };
    } catch (error) {
        return { status: 'error', message: error.message };
    }
}

// ============================================================
// 7. حفظ في مجلد (يعمل محلياً على الحاسوب والهاتف لجميع المستخدمين)
// ============================================================
async function saveToFolder(surahNum, mushafId, reciterId) {
    // 📱 على الهاتف أو الويب العام: يقوم بتصدير وحفظ الملف مباشرة باسم 002.json
    if (IS_MOBILE_APP) {
        const res = await exportAlignment(surahNum, mushafId, reciterId);
        if (res.status === 'exported') {
            return { 
                status: 'saved', 
                path: res.path || `${String(surahNum).padStart(3, '0')}.json (في مجلد التنزيلات أو المستندات)` 
            };
        }
        return res;
    }

    // 💻 على الحاسوب المحلي (Python Server): يبقى كما هو 100%
    const result = await fetchAlignment(surahNum, mushafId, reciterId);
    if (result.status !== 'found') {
        return { status: 'error', message: 'لا توجد توقيتات' };
    }

    return {
        status: 'saved',
        path: `alignments/${mushafId}/${reciterId}/${String(surahNum).padStart(3, '0')}.json`
    };
}


// ============================================================
// تصدير الدوال
// ============================================================
window.SERVER_BASE_URL = SERVER_BASE_URL;
window.fetchAlignment = fetchAlignment;
window.saveAlignment = saveAlignment;
window.listAlignments = listAlignments;
window.verifyAudioUrl = verifyAudioUrl;
window.exportAlignment = exportAlignment;
window.importAlignment = importAlignment;
window.saveToFolder = saveToFolder;

console.log(`✅ server-client.js محمّل (${IS_MOBILE_APP ? 'Mobile/APK mode' : 'Python mode'})`);
