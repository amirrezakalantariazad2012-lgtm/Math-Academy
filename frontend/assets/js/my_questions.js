/**
 * سوالات من — user question bank (image-based)
 */

function getQuizUser() {
    try {
        return JSON.parse(sessionStorage.getItem('user') || 'null');
    } catch {
        return null;
    }
}

function getQuizUserId() {
    const user = getQuizUser();
    if (!user || !user.id || user.id === 0) return null;
    return user.id;
}

function readImageFile(file) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            reject(new Error('invalid'));
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
    });
}

function bindImageUpload(slotEl, onReady) {
    if (!slotEl) return;
    const input = slotEl.querySelector('input[type="file"]');
    const preview = slotEl.querySelector('.myq-upload-preview');
    const btn = slotEl.querySelector('.myq-upload-btn');
    if (!input || !preview || !btn) return;

    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        try {
            const dataUrl = await readImageFile(file);
            preview.innerHTML = `<img src="${dataUrl}" alt="">`;
            preview.dataset.value = dataUrl;
            slotEl.classList.add('has-image');
            if (onReady) onReady(dataUrl);
        } catch {
            if (typeof showAppAlert === 'function') showAppAlert('لطفاً یک تصویر معتبر انتخاب کنید.', 'توجه', 'warning');
        }
    });
}

function getSlotImage(slotEl) {
    const preview = slotEl?.querySelector('.myq-upload-preview');
    return preview?.dataset.value || '';
}

function setSlotImage(slotId, dataUrl) {
    const slot = document.getElementById(slotId);
    if (!slot) return;
    const preview = slot.querySelector('.myq-upload-preview');
    if (!preview) return;
    if (dataUrl) {
        preview.innerHTML = `<img src="${dataUrl}" alt="">`;
        preview.dataset.value = dataUrl;
        slot.classList.add('has-image');
    } else {
        preview.innerHTML = '<span class="myq-upload-placeholder">📷</span>';
        delete preview.dataset.value;
        slot.classList.remove('has-image');
    }
}

function closeAllMyqPickers(except) {
    document.querySelectorAll('.myq-picker.is-open').forEach(picker => {
        if (picker === except) return;
        picker.classList.remove('is-open');
        const menu = picker.querySelector('.myq-picker-menu');
        const trigger = picker.querySelector('.myq-picker-trigger');
        if (menu) menu.hidden = true;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
}

function initMyqPicker(rootEl, { placeholder, options = [] } = {}) {
    if (!rootEl) return null;

    const trigger = rootEl.querySelector('.myq-picker-trigger');
    const menu = rootEl.querySelector('.myq-picker-menu');
    const textEl = rootEl.querySelector('.myq-picker-text');
    const hiddenInput = rootEl.querySelector('input[type="hidden"]');
    let currentValue = hiddenInput?.value || '';

    function renderOptions(items) {
        if (!menu) return;
        menu.innerHTML = '';
        items.forEach(item => {
            const li = document.createElement('li');
            li.className = 'myq-picker-option';
            li.setAttribute('role', 'option');
            li.dataset.value = String(item.value);
            li.textContent = item.label;
            if (String(item.value) === String(currentValue)) {
                li.classList.add('is-selected');
                li.setAttribute('aria-selected', 'true');
            } else {
                li.setAttribute('aria-selected', 'false');
            }
            li.addEventListener('click', (e) => {
                e.stopPropagation();
                setValue(item.value, item.label);
                closePicker();
            });
            menu.appendChild(li);
        });
    }

    function updateDisplay(label) {
        if (!textEl) return;
        if (currentValue) {
            textEl.textContent = label || currentValue;
            textEl.classList.remove('is-placeholder');
        } else {
            textEl.textContent = placeholder || 'انتخاب کنید';
            textEl.classList.add('is-placeholder');
        }
    }

    function openPicker() {
        closeAllMyqPickers(rootEl);
        rootEl.classList.add('is-open');
        if (menu) menu.hidden = false;
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
    }

    function closePicker() {
        rootEl.classList.remove('is-open');
        if (menu) menu.hidden = true;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
    }

    function setValue(value, label) {
        currentValue = value ? String(value) : '';
        if (hiddenInput) hiddenInput.value = currentValue;
        updateDisplay(label);
        menu?.querySelectorAll('.myq-picker-option').forEach(opt => {
            const selected = opt.dataset.value === currentValue;
            opt.classList.toggle('is-selected', selected);
            opt.setAttribute('aria-selected', selected ? 'true' : 'false');
        });
    }

    trigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (rootEl.classList.contains('is-open')) {
            closePicker();
        } else {
            openPicker();
        }
    });

    renderOptions(options);
    updateDisplay();

    return {
        getValue: () => currentValue,
        setValue,
        setOptions: (items) => {
            renderOptions(items);
            const selected = items.find(i => String(i.value) === String(currentValue));
            updateDisplay(selected?.label);
        },
        reset: () => setValue('', ''),
    };
}

if (!window.__myqPickerDocBound) {
    window.__myqPickerDocBound = true;
    document.addEventListener('click', () => closeAllMyqPickers());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllMyqPickers();
    });
}

function initMyQuestionsPanel() {
    const panel = document.getElementById('quiz-my-questions');
    if (!panel || panel.dataset.bound === '1') return;
    panel.dataset.bound = '1';

    const userId = getQuizUserId();
    const guestMsg = document.getElementById('myq-guest-msg');
    const formWrap = document.getElementById('myq-form-wrap');
    const topicInput = document.getElementById('myq-topic');
    const correctInput = document.getElementById('myq-correct');
    const listEl = document.getElementById('myq-list');
    const msgEl = document.getElementById('myq-msg');
    const saveBtn = document.getElementById('myq-save-btn');

    let topicPicker = null;
    let correctPicker = null;
    let difficultyPicker = null;
    let editingQuestionId = null;
    let deleteTargetId = null;
    let myQuestionsCache = [];
    let topicOptionsCache = [];

    const cancelEditBtn = document.getElementById('myq-cancel-edit-btn');
    const viewModal = document.getElementById('myq-view-modal');
    const deleteModal = document.getElementById('myq-delete-modal');
    const viewBody = document.getElementById('myq-view-body');
    const viewTitle = document.getElementById('myq-view-title');
    const deleteConfirmBtn = document.getElementById('myq-delete-confirm');

    function openMyqModal(modal) {
        if (!modal) return;
        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
    }

    function closeMyqModal(modal) {
        if (!modal) return;
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
    }

    document.querySelectorAll('[data-myq-modal-dismiss]').forEach(el => {
        el.addEventListener('click', () => {
            closeMyqModal(viewModal);
            closeMyqModal(deleteModal);
            deleteTargetId = null;
        });
    });

    function setEditMode(questionId) {
        editingQuestionId = questionId || null;
        if (saveBtn) {
            saveBtn.textContent = editingQuestionId
                ? '💾 ذخیره تغییرات'
                : '➕ افزودن به بانک سوالات';
        }
        if (cancelEditBtn) {
            cancelEditBtn.style.display = editingQuestionId ? 'inline-flex' : 'none';
        }
        const introTitle = panel.querySelector('.myq-form-intro .myq-form-title');
        if (introTitle) {
            introTitle.textContent = editingQuestionId ? 'ویرایش سوال' : 'اطلاعات سوال';
        }
    }

    function loadQuestionIntoForm(q) {
        if (!q) return;
        setEditMode(q.question_id);
        topicPicker?.setValue(String(q.topic_id), q.topic_title);
        const correctLabels = { الف: 'گزینه الف', ب: 'گزینه ب', ج: 'گزینه ج', د: 'گزینه د' };
        correctPicker?.setValue(q.correct, correctLabels[q.correct] || q.correct);
        /* راند ۲۸: سطح ذخیره‌شدهٔ سوال در فرم بیاید */
        const diffLabels = { 'ساده': '🟢 ساده', 'متوسط': '🟡 متوسط', 'سخت': '🔴 سخت' };
        difficultyPicker?.setValue(q.difficulty || 'ساده', diffLabels[q.difficulty || 'ساده'] || q.difficulty || 'ساده');
        setSlotImage('myq-slot-question', q.text_image);
        setSlotImage('myq-slot-a', q.option_a_image);
        setSlotImage('myq-slot-b', q.option_b_image);
        setSlotImage('myq-slot-c', q.option_c_image);
        setSlotImage('myq-slot-d', q.option_d_image);
        setSlotImage('myq-slot-explanation', q.explanation_image || '');
        panel.querySelector('.myq-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function showQuestionView(q) {
        if (!viewBody || !viewTitle) return;
        viewTitle.textContent = `مشاهده سوال — ${q.topic_title}`;
        const optionKeys = ['option_a_image', 'option_b_image', 'option_c_image', 'option_d_image'];
        const labels = ['الف', 'ب', 'ج', 'د'];
        let optionsHtml = '';
        labels.forEach((letter, i) => {
            const img = q[optionKeys[i]] || q.option_images?.[i];
            if (!img) return;
            optionsHtml += `<div class="myq-view-option ${q.correct === letter ? 'is-correct' : ''}"><span class="myq-view-option-label">${letter}</span><img src="${img}" alt="گزینه ${letter}"></div>`;
        });
        viewBody.innerHTML = `
            <div class="myq-view-section">
                <h4>صورت سوال</h4>
                <div class="myq-view-image"><img src="${q.text_image}" alt="صورت سوال"></div>
            </div>
            <div class="myq-view-section">
                <h4>گزینه‌ها — پاسخ صحیح: ${quizEscapeHtml(q.correct)}</h4>
                <div class="myq-view-options">${optionsHtml}</div>
            </div>
            ${q.explanation_image ? `<div class="myq-view-section"><h4>توضیح</h4><div class="myq-view-image"><img src="${q.explanation_image}" alt="توضیح"></div></div>` : ''}
            <div class="myq-view-section myq-view-ai">
                <button type="button" class="aie-btn" id="myq-ai-explain-btn">🧑‍🏫 حل گام‌به‌گام این سوال با هوش مصنوعی</button>
                <div id="myq-ai-explain-out" hidden></div>
            </div>
        `;
        const aiBtn0 = viewBody.querySelector('#myq-ai-explain-btn');
        const aiOut0 = viewBody.querySelector('#myq-ai-explain-out');
        if (aiBtn0 && aiOut0) {
            aiBtn0.addEventListener('click', async () => {
                if (!window.AIEverywhere) return;
                aiBtn0.disabled = true;
                await window.AIEverywhere.mountCheckAnswer(aiOut0, {
                    question_image: q.text_image || '',
                    explanation_image: q.explanation_image || '',
                    correct_letter: q.correct || '',
                });
                aiBtn0.disabled = false;
                aiBtn0.hidden = true;
            });
        }
        openMyqModal(viewModal);
    }

    if (!userId) {
        if (guestMsg) guestMsg.style.display = 'block';
        if (formWrap) formWrap.style.display = 'none';
        return;
    }
    if (guestMsg) guestMsg.style.display = 'none';
    if (formWrap) formWrap.style.display = 'block';

    document.querySelectorAll('.myq-upload-slot').forEach(slot => bindImageUpload(slot));

    correctPicker = initMyqPicker(document.getElementById('myq-correct-picker'), {
        placeholder: 'انتخاب کنید',
        options: [
            { value: 'الف', label: 'گزینه الف' },
            { value: 'ب', label: 'گزینه ب' },
            { value: 'ج', label: 'گزینه ج' },
            { value: 'د', label: 'گزینه د' },
        ],
    });

    /* راند ۲۸: انتخاب سطح دشواری سوال خودکاربر */
    difficultyPicker = initMyqPicker(document.getElementById('myq-difficulty-picker'), {
        placeholder: 'انتخاب سطح (پیش‌فرض: ساده)',
        options: [
            { value: 'ساده', label: '🟢 ساده' },
            { value: 'متوسط', label: '🟡 متوسط' },
            { value: 'سخت', label: '🔴 سخت' },
        ],
    });

    topicPicker = initMyqPicker(document.getElementById('myq-topic-picker'), {
        placeholder: 'انتخاب مبحث',
        options: [],
    });

    async function loadTopicsIntoSelect() {
        if (!topicPicker) return;
        try {
            const res = await fetch(`/api/quiz/topics?user_id=${userId}`);
            const topics = await res.json();
            topicOptionsCache = topics.map(t => ({ value: t.id, label: t.title }));
            topicPicker.setOptions(topicOptionsCache);
        } catch {
            topicPicker.setOptions([]);
        }
    }

    async function loadMyQuestions() {
        if (!listEl) return;
        listEl.innerHTML = '<p class="myq-loading">در حال بارگذاری...</p>';
        try {
            const res = await fetch(`/api/quiz/my-questions?user_id=${userId}`);
            const data = await res.json();
            if (!data.success) {
                listEl.innerHTML = '<p class="myq-empty">خطا در بارگذاری سوالات</p>';
                return;
            }
            if (!data.questions.length) {
                myQuestionsCache = [];
                listEl.innerHTML = `<div class="myq-empty" role="status">
                    <p>هنوز سوالی در بانک شخصی‌ات نداری 📝</p>
                    <p>از فرم بالا مبحث و پاسخ صحیح را انتخاب و تصویر سؤال و گزینه‌ها را بارگذاری کن؛ بعد می‌توانی در آزمون از «فقط سوالات من» استفاده کنی.</p>
                    <button type="button" class="quiz-start-btn" id="myq-empty-cta" style="min-height:44px">➕ ساخت اولین سؤال من</button>
                </div>`;
                listEl.querySelector('#myq-empty-cta')?.addEventListener('click', () => {
                    const form = panel.querySelector('.myq-form-card');
                    if (form) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    panel.querySelector('#myq-topic-picker .myq-picker-trigger')?.focus();
                });
                return;
            }
            myQuestionsCache = data.questions;
            listEl.innerHTML = '';
            data.questions.forEach(q => {
                const card = document.createElement('div');
                card.className = 'myq-card';
                const imgSafe = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(String(q.text_image || '').trim())
                    ? String(q.text_image).trim() : '';
                card.innerHTML = `
                    <div class="myq-card-image">
                        ${imgSafe ? `<img src="${quizEscapeHtml(imgSafe)}" alt="سوال">` : '<span>📝</span>'}
                    </div>
                    <div class="myq-card-meta">
                        <span class="myq-card-topic">${quizEscapeHtml(q.topic_title)}</span>
                        <span class="myq-card-badge">پاسخ: ${quizEscapeHtml(q.correct)}</span>
                        ${q.difficulty ? `<span class="myq-card-badge myq-card-badge--diff">سطح: ${quizEscapeHtml(q.difficulty)}</span>` : ''}
                        <div class="myq-card-actions">
                            <button type="button" class="myq-card-btn" data-action="view" data-id="${q.question_id}">مشاهده</button>
                            <button type="button" class="myq-card-btn" data-action="edit" data-id="${q.question_id}">ویرایش</button>
                            <button type="button" class="myq-card-btn myq-card-btn--danger" data-action="delete" data-id="${q.question_id}">حذف</button>
                        </div>
                    </div>
                `;
                listEl.appendChild(card);
            });

            listEl.querySelectorAll('.myq-card-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = parseInt(btn.dataset.id, 10);
                    const q = myQuestionsCache.find(item => item.question_id === id);
                    if (!q) return;
                    const action = btn.dataset.action;
                    if (action === 'view') showQuestionView(q);
                    else if (action === 'edit') loadQuestionIntoForm(q);
                    else if (action === 'delete') {
                        deleteTargetId = id;
                        openMyqModal(deleteModal);
                    }
                });
            });
        } catch {
            listEl.innerHTML = '<p class="myq-empty">خطا در ارتباط با سرور</p>';
        }
    }

    function resetForm() {
        panel.querySelectorAll('.myq-upload-slot').forEach(slot => {
            slot.classList.remove('has-image');
            const preview = slot.querySelector('.myq-upload-preview');
            if (preview) {
                preview.innerHTML = '<span class="myq-upload-placeholder">📷</span>';
                delete preview.dataset.value;
            }
            const input = slot.querySelector('input[type="file"]');
            if (input) input.value = '';
        });
        if (topicPicker) topicPicker.reset();
        if (correctPicker) correctPicker.reset();
        if (difficultyPicker) difficultyPicker.reset();
        setEditMode(null);
    }

    cancelEditBtn?.addEventListener('click', () => {
        resetForm();
        showMyqMsg('', '');
    });

    deleteConfirmBtn?.addEventListener('click', async () => {
        if (!deleteTargetId) return;
        deleteConfirmBtn.disabled = true;
        try {
            const res = await fetch(`/api/quiz/my-questions/${deleteTargetId}?user_id=${userId}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (!data.success) {
                showMyqMsg(data.error || 'خطا در حذف', 'error');
                return;
            }
            closeMyqModal(deleteModal);
            if (editingQuestionId === deleteTargetId) resetForm();
            deleteTargetId = null;
            showMyqMsg('سوال حذف شد.', 'success');
            loadMyQuestions();
            if (typeof window.refreshQuizTopics === 'function') window.refreshQuizTopics();
        } catch {
            showMyqMsg('خطا در ارتباط با سرور', 'error');
        } finally {
            deleteConfirmBtn.disabled = false;
        }
    });

    function showMyqMsg(text, type) {
        if (!msgEl) return;
        msgEl.textContent = text;
        msgEl.className = `myq-msg ${type || ''}`;
    }

    saveBtn?.addEventListener('click', async () => {
        const topicId = parseInt(topicPicker?.getValue() || topicInput?.value || '0', 10);
        const correct = correctPicker?.getValue() || correctInput?.value || '';
        const slots = {
            text_image: getSlotImage(document.getElementById('myq-slot-question')),
            option_a_image: getSlotImage(document.getElementById('myq-slot-a')),
            option_b_image: getSlotImage(document.getElementById('myq-slot-b')),
            option_c_image: getSlotImage(document.getElementById('myq-slot-c')),
            option_d_image: getSlotImage(document.getElementById('myq-slot-d')),
            explanation_image: getSlotImage(document.getElementById('myq-slot-explanation')) || null,
        };

        if (!topicId) {
            showMyqMsg('لطفاً مبحث را انتخاب کنید.', 'error');
            return;
        }
        if (!correct) {
            showMyqMsg('لطفاً گزینه صحیح را انتخاب کنید.', 'error');
            return;
        }
        const required = ['text_image', 'option_a_image', 'option_b_image', 'option_c_image', 'option_d_image'];
        if (required.some(k => !slots[k])) {
            showMyqMsg('لطفاً تصویر صورت سوال و هر چهار گزینه را بارگذاری کنید.', 'error');
            return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'در حال ذخیره...';
        try {
            const payload = {
                user_id: userId,
                topic_id: topicId,
                correct,
                difficulty: (difficultyPicker?.getValue() || 'ساده'),
                ...slots,
            };
            const url = editingQuestionId
                ? `/api/quiz/my-questions/${editingQuestionId}`
                : '/api/quiz/my-questions';
            const res = await fetch(url, {
                method: editingQuestionId ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!data.success) {
                showMyqMsg(data.error || 'خطا در ذخیره سوال', 'error');
                return;
            }
            showMyqMsg(
                editingQuestionId ? 'سوال با موفقیت ویرایش شد.' : 'سوال با موفقیت به بانک «سوالات من» اضافه شد.',
                'success'
            );
            resetForm();
            loadMyQuestions();
            if (typeof window.refreshQuizTopics === 'function') {
                window.refreshQuizTopics();
            }
        } catch {
            showMyqMsg('خطا در ارتباط با سرور', 'error');
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = editingQuestionId
                ? '💾 ذخیره تغییرات'
                : '➕ افزودن به بانک سوالات';
        }
    });

    loadTopicsIntoSelect();
    loadMyQuestions();
}

function initQuizTabs() {
    const tabs = document.querySelectorAll('[data-quiz-tab]');
    const setupPanel = document.getElementById('quiz-setup');
    const myPanel = document.getElementById('quiz-my-questions');
    if (!tabs.length || !setupPanel || !myPanel) return;

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const name = tab.getAttribute('data-quiz-tab');
            if (name !== 'setup' && name !== 'my') return; /* تب هوشمند/تاریخچه مال ماژول خودش است */
            tabs.forEach(t => t.classList.toggle('active', t === tab));
            const isSetup = name === 'setup';
            setupPanel.classList.toggle('quiz-panel-hidden', !isSetup);
            myPanel.classList.toggle('quiz-panel-hidden', isSetup);
            if (isSetup && typeof window.refreshQuizTopics === 'function') {
                window.refreshQuizTopics();
            }
            if (!isSetup) {
                initMyQuestionsPanel();
                myPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            if (typeof window.persistQuizSetupState === 'function') {
                window.persistQuizSetupState();
            }
        });
    });
}
