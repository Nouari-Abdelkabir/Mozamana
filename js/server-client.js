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
// 2. حفظ توقيتات (تلقائي ويدوي)
// ============================================================
async function saveAlignment(surahNum, mushafId, reciterId, alignmentData) {
    const surahPadded = String(surahNum).padStart(3, '0');
    alignmentData.updated_at = new Date().toISOString();

    // 📱 وضع الهاتف (APK): الحفظ الفوري في ذاكرة الهاتف
    if (IS_MOBILE_APP) {
        try {
            const key = getStorageKey(mushafId, reciterId, surahPadded);
            localStorage.setItem(key, JSON.stringify(alignmentData));
            
            const virtualPath = `Documents/Mozamana/alignments/${mushafId}/${reciterId}/${surahPadded}.json`;
            console.log(`📱 تم الحفظ في الهاتف: ${virtualPath}`);
            
            return { status: 'saved', path: virtualPath };
        } catch (error) {
            return { status: 'error', message: 'امتلاء ذاكرة التخزين المؤقت: ' + error.message };
        }
    }

    // 💻 وضع الحاسوب (Python Server)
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
