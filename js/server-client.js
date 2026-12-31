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
// 1. جلب توقيتات موجودة (يقرأ من مجلد الهاتف + الذاكرة + المدمج)
// ============================================================
async function fetchAlignment(surahNum, mushafId, reciterId) {
    const surahPadded = String(surahNum).padStart(3, '0');

    // 📱 وضع الهاتف (APK) أو الويب
    if (IS_MOBILE_APP) {
        const key = getStorageKey(mushafId, reciterId, surahPadded);

        // 1. إذا كان داخل تطبيق APK: ابحث أولاً في مجلد الهاتف الفعلي (Documents أو DATA)
        if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) {
            const { Filesystem } = window.Capacitor.Plugins;
            const baseFolder = localStorage.getItem('mozamana_custom_folder') || 'Mozamana/alignments';
            const fullPath = `${baseFolder}/${mushafId}/${reciterId}/${surahPadded}.json`;

            for (const dir of ['DOCUMENTS', 'DATA']) {
                try {
                    const fileRes = await Filesystem.readFile({
                        path: fullPath,
                        directory: dir,
                        encoding: 'utf8'
                    });

                    if (fileRes && fileRes.data) {
                        const parsedData = JSON.parse(fileRes.data);
                        // مزامنة الملف المقروء مع ذاكرة التطبيق الداخلية لسرعة الوصول
                        localStorage.setItem(key, JSON.stringify(parsedData));
                        console.log(`📂 تم التعرف على الملف من مجلد الهاتف (${dir}): ${fullPath}`);
                        return { status: 'found', data: parsedData, source: 'phoneFolder' };
                    }
                } catch (e) {
                    // الملف غير موجود في هذا المسار، ننتقل للمحاولة التالية
                }
            }
        }

        // 2. البحث في ذاكرة التطبيق الداخلية (localStorage)
        const localData = localStorage.getItem(key);
        if (localData) {
            try {
                return { status: 'found', data: JSON.parse(localData), source: 'localStorage' };
            } catch (e) {
                console.error('خطأ في قراءة البيانات المحلية:', e);
            }
        }

        // 3. البحث في مجلد alignments المدمج داخل التطبيق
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
let selectedDirectoryHandle = null;

// دالة مساعدة لكتابة الملف الفعلي في المجلد المختار على الهاتف (APK)
// دالة مساعدة لكتابة الملف الفعلي في المجلد المختار على الهاتف (APK)
async function writeSilentToPhoneFolder(surahNum, mushafId, reciterId, alignmentData) {
    if (!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem)) return null;

    const { Filesystem } = window.Capacitor.Plugins;
    const baseFolder = localStorage.getItem('mozamana_custom_folder') || 'Mozamana/alignments';
    const surahPadded = String(surahNum).padStart(3, '0');
    const fullPath = `${baseFolder}/${mushafId}/${reciterId}/${surahPadded}.json`;
    const json = JSON.stringify(alignmentData, null, 2);

    try {
        // 1. طلب صلاحيات التخزين من نظام الأندرويد إذا لم تكن ممنوحة بعد
        if (Filesystem.requestPermissions) {
            await Filesystem.requestPermissions();
        }

        // 2. المحاولة الأولى: الحفظ في مجلد المستندات العام (Documents)
        await Filesystem.writeFile({
            path: fullPath,
            data: json,
            directory: 'DOCUMENTS',
            encoding: 'utf8',
            recursive: true
        });

        localStorage.setItem('mozamana_auto_folder_enabled', 'true');
        return `Documents/${fullPath}`;
    } catch (e) {
        console.warn('فشل الحفظ في DOCUMENTS، جاري الحفظ في ذاكرة التطبيق الخاصة:', e);
        try {
            // 3. المحاولة البديلة المضمونة 100% على أندرويد 11-15: مجلد التطبيق الخاص (DATA)
            await Filesystem.writeFile({
                path: fullPath,
                data: json,
                directory: 'DATA',
                encoding: 'utf8',
                recursive: true
            });

            localStorage.setItem('mozamana_auto_folder_enabled', 'true');
            return `Android/data/com.nouari.mozamana/files/${fullPath}`;
        } catch (err2) {
            console.error('فشل الحفظ البديل:', err2);
            return null;
        }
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
// 7. حفظ في مجلد (يختار المجلد أول مرة ثم يحفظ تلقائياً بداخله)
// ============================================================
async function saveToFolder(surahNum, mushafId, reciterId) {
    const surahPadded = String(surahNum).padStart(3, '0');
    const result = await fetchAlignment(surahNum, mushafId, reciterId);
    if (result.status !== 'found') {
        return { status: 'error', message: 'لا توجد توقيتات' };
    }

    // 1. إذا كنا داخل تطبيق الأندرويد المثبت (APK)
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
        let baseFolder = localStorage.getItem('mozamana_custom_folder');
        
        // في أول مرة فقط: اسأل المستخدم عن مسار المجلد داخل Documents واحفظ اختياره
        if (!baseFolder) {
            const chosen = prompt(
                'اختر اسم مسار المجلد داخل مجلد المستندات (Documents) في هاتفك للحفظ التلقائي مستقبلاً:',
                'Mozamana/alignments'
            );
            if (!chosen || !chosen.trim()) {
                return { status: 'cancelled' };
            }
            baseFolder = chosen.trim().replace(/^\/+|\/+$/g, '');
            localStorage.setItem('mozamana_custom_folder', baseFolder);
        }

        const savedPath = await writeSilentToPhoneFolder(surahNum, mushafId, reciterId, result.data);
        if (savedPath) {
            return { status: 'saved', path: savedPath };
        }
        return { status: 'error', message: 'تعذر الوصول لذاكرة الهاتف، تأكد من صلاحيات التخزين' };
    }

    // 2. إذا كان المتصفح يدعم اختيار المجلد الفعلي (مثل الحاسوب أو متصفح يدعم File System API)
    if (IS_MOBILE_APP && 'showDirectoryPicker' in window) {
        try {
            if (!selectedDirectoryHandle) {
                selectedDirectoryHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
            }
            const mushafDir = await selectedDirectoryHandle.getDirectoryHandle(mushafId, { create: true });
            const reciterDir = await mushafDir.getDirectoryHandle(reciterId, { create: true });
            const fileHandle = await reciterDir.getFileHandle(`${surahPadded}.json`, { create: true });
            
            const writable = await fileHandle.createWritable();
            await writable.write(JSON.stringify(result.data, null, 2));
            await writable.close();

            return {
                status: 'saved',
                path: `${selectedDirectoryHandle.name}/${mushafId}/${reciterId}/${surahPadded}.json`
            };
        } catch (err) {
            if (err.name === 'AbortError') return { status: 'cancelled' };
            console.warn('فشل اختيار المجلد عبر المتصفح:', err);
        }
    }

    // 3. متصفح هاتف عادي (Chrome Mobile)
    if (IS_MOBILE_APP) {
        const expectedPath = `alignments/${mushafId}/${reciterId}/${surahPadded}.json`;
        await exportAlignment(surahNum, mushafId, reciterId);
        return {
            status: 'saved',
            path: `${expectedPath}\n(تم تنزيل ${surahPadded}.json؛ استخدم تطبيق APK للحفظ التلقائي داخل المجلد)`
        };
    }

    // 4. الحاسوب المحلي (Python Server)
    return {
        status: 'saved',
        path: `alignments/${mushafId}/${reciterId}/${surahPadded}.json`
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
