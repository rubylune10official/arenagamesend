let currentProfileId = 1;
let currentConversationId = null;
let currentAppUserId = null;
let typingTimeout = null;
let convRefreshTimer = null;
let conversationsCache = [];
const socket = io();

window.addEventListener('DOMContentLoaded', async () => {
    await loadProfiles();
    setupSocket();

    // Send on Enter key smoothly
    const msgInput = document.getElementById('msgInput');
    if (msgInput) {
        msgInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendTextMessage();
            }
        });
    }
});

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setupSocket() {
    socket.emit('register_session', { type: 'admin', id: currentProfileId });

    socket.on('new_message', (msg) => {
        if (msg.conversation_id === currentConversationId) {
            renderSingleMessage(msg);
            socket.emit('mark_seen', { conversation_id: currentConversationId, message_ids: [msg.id] });
        }
        debouncedLoadConversations();
    });

    socket.on('messages_delivered', ({ conversation_id }) => {
        if (conversation_id === currentConversationId) {
            document.querySelectorAll('.status-indicator.sent').forEach(el => {
                el.className = 'status-indicator delivered';
                el.innerText = ' ✓✓';
            });
        }
    });

    socket.on('messages_seen', ({ conversation_id }) => {
        if (conversation_id === currentConversationId) {
            document.querySelectorAll('.status-indicator').forEach(el => {
                el.className = 'status-indicator seen';
                el.innerText = ' ✓✓ (Seen)';
            });
        }
    });

    socket.on('presence_update', (data) => {
        if (data.type === 'user' && data.id === currentAppUserId) {
            updateActivityDisplay(data.status, data.last_seen);
        }
    });

    socket.on('user_typing', (data) => {
        if (data.conversation_id === currentConversationId && data.sender_type === 'user') {
            const indicator = document.getElementById('typingIndicator');
            indicator.style.display = data.is_typing ? 'block' : 'none';
        }
    });

    socket.on('message_expired', ({ message_id }) => {
        const el = document.getElementById(`msg-${message_id}`);
        if (el) el.remove();
    });
}

function debouncedLoadConversations() {
    clearTimeout(convRefreshTimer);
    convRefreshTimer = setTimeout(() => {
        loadConversations();
    }, 150);
}

function updateActivityDisplay(status, lastSeenMs) {
    const sub = document.getElementById('userActivitySubtitle');
    if (status === 'online') {
        sub.innerHTML = '<span style="color:#22c55e; font-weight:600;">● Online</span>';
    } else {
        sub.innerText = formatLastSeen(lastSeenMs);
    }
}

function formatLastSeen(timestamp) {
    if (!timestamp) return 'Offline';
    const diffMinutes = Math.floor((Date.now() - timestamp) / 60000);
    if (diffMinutes < 1) return 'Active just now';
    if (diffMinutes < 60) return `Active ${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `Active ${diffHours}h ago`;
    return `Last seen ${new Date(timestamp).toLocaleDateString()}`;
}

function handleTyping() {
    if (!currentConversationId) return;
    socket.emit('typing', { conversation_id: currentConversationId, is_typing: true });

    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
        socket.emit('typing', { conversation_id: currentConversationId, is_typing: false });
    }, 2000);
}

async function loadProfiles() {
    const res = await adminFetch('/api/profiles');
    if (!res || !res.ok) return;
    const profiles = await res.json();
    const switcher = document.getElementById('profileSwitcher');

    if (profiles.length === 0) {
        switcher.innerHTML = '<option value="">No personas available</option>';
        return;
    }

    const urlParams = new URLSearchParams(window.location.search);
    const targetId = parseInt(urlParams.get('persona_id'));

    switcher.innerHTML = profiles.map(p => `
        <option value="${p.id}" ${p.id === targetId ? 'selected' : ''}>
            ${escapeHtml(p.display_name)} (@${escapeHtml(p.username)})
        </option>
    `).join('');

    switchPersona(targetId && profiles.some(p => p.id === targetId) ? targetId : profiles[0].id);
}

function switchPersona(profileId) {
    currentProfileId = parseInt(profileId);
    currentConversationId = null;
    currentAppUserId = null;

    document.getElementById('chatWorkspace').classList.remove('chat-open');
    document.getElementById('activeUserName').innerText = 'Select a conversation';
    document.getElementById('userActivitySubtitle').innerText = 'Offline';
    document.getElementById('typingIndicator').style.display = 'none';
    document.getElementById('messageFeed').innerHTML = `
        <div class="chat-empty-state">
            <div style="font-size: 2rem;">💬</div>
            <p>Choose a player from the left to view messages or start Truth & Dare.</p>
        </div>
    `;

    socket.emit('register_session', { type: 'admin', id: currentProfileId });
    loadConversations();
}

async function loadConversations() {
    const res = await adminFetch(`/api/messages/conversations?profile_id=${currentProfileId}`);
    if (!res || !res.ok) return;
    conversationsCache = await res.json();
    renderConversationList();
}

function filterConversations() {
    renderConversationList();
}

function renderConversationList() {
    const list = document.getElementById('conversationList');
    const searchEl = document.getElementById('convSearchInput');
    const query = searchEl ? searchEl.value.trim().toLowerCase() : '';

    const filtered = query
        ? conversationsCache.filter(c => (c.username || '').toLowerCase().includes(query))
        : conversationsCache;

    if (filtered.length === 0) {
        list.innerHTML = `<li style="padding:1.25rem; color:#94a3b8; font-size:0.86rem; text-align:center;">
            ${query ? 'No matching users found' : 'No active user messages'}
        </li>`;
        return;
    }

    list.innerHTML = filtered.map(c => {
        const initial = (c.username || 'U').charAt(0).toUpperCase();
        const safeUser = escapeHtml(c.username);
        const safePreview = escapeHtml(c.last_message || 'Sent an attachment');
        return `
            <li class="conv-item ${c.id === currentConversationId ? 'active' : ''}"
                data-conv-id="${c.id}"
                data-user-id="${c.user_id}"
                data-username="${safeUser}"
                onclick="openConversationFromEl(this)">
                <div class="conv-avatar">${escapeHtml(initial)}</div>
                <div class="conv-meta">
                    <div class="conv-name">@${safeUser}</div>
                    <div class="conv-preview">${safePreview}</div>
                </div>
                ${c.unread_count > 0 ? `<span class="unread-pill">${c.unread_count}</span>` : ''}
            </li>
        `;
    }).join('');
}

function openConversationFromEl(el) {
    const convId = parseInt(el.getAttribute('data-conv-id'));
    const userId = parseInt(el.getAttribute('data-user-id'));
    const username = el.getAttribute('data-username');
    openConversation(convId, userId, username);
}

function openConversation(convId, userId, username) {
    currentConversationId = convId;
    currentAppUserId = userId;
    document.getElementById('activeUserName').innerText = `@${username}`;
    document.getElementById('typingIndicator').style.display = 'none';
    document.getElementById('chatWorkspace').classList.add('chat-open');

    socket.emit('join_conversation', { conversation_id: convId });
    socket.emit('mark_seen', { conversation_id: convId });

    fetchMessages();
    renderConversationList();
    // Refresh unread count quietly
    debouncedLoadConversations();
}

function backToConversations() {
    document.getElementById('chatWorkspace').classList.remove('chat-open');
    currentConversationId = null;
    currentAppUserId = null;
    document.getElementById('typingIndicator').style.display = 'none';
    renderConversationList();
}

function toggleMediaTray(forceState) {
    const tray = document.getElementById('mediaTray');
    const btn = document.getElementById('attachToggleBtn');
    if (!tray || !btn) return;

    const isCurrentlyCollapsed = tray.classList.contains('collapsed-mobile');
    const shouldShow = typeof forceState === 'boolean' ? forceState : isCurrentlyCollapsed;

    tray.classList.toggle('collapsed-mobile', !shouldShow);
    btn.classList.toggle('open', shouldShow);
}

async function fetchMessages() {
    const feed = document.getElementById('messageFeed');
    const res = await adminFetch(`/api/messages/${currentConversationId}`);
    if (!res || !res.ok) return;
    const messages = await res.json();

    if (messages.length === 0) {
        feed.innerHTML = `
            <div class="chat-empty-state">
                <p>No messages yet. Say hello!</p>
            </div>
        `;
        return;
    }

    feed.innerHTML = messages.map(renderMessageHtml).join('');
    scrollFeedToBottom(false);
}

function scrollFeedToBottom(smooth = false) {
    const feed = document.getElementById('messageFeed');
    if (!feed) return;
    feed.scrollTo({
        top: feed.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto'
    });
}

function renderMessageHtml(m) {
    const isOut = m.sender_type === 'admin';
    let statusText = ' ✓';
    let statusClass = 'sent';
    if (m.seen_at) {
        statusText = ' ✓✓ (Seen)';
        statusClass = 'seen';
    } else if (m.delivered_at) {
        statusText = ' ✓✓';
        statusClass = 'delivered';
    }

    return `
        <div class="message-bubble ${isOut ? 'out' : 'in'}" id="msg-${m.id}">
            ${m.message_type === 'audio' && m.audio_url
            ? `<audio controls src="${escapeHtml(m.audio_url)}" style="max-width: 100%; width: 240px; height: 36px; margin-bottom: 4px;"></audio>`
            : `<p>${escapeHtml(m.message_text || '')}</p>`}
            ${m.actual_media_type === 'photo'
            ? `<img src="${escapeHtml(m.file_url || m.blurred_preview_url)}" class="chat-img" loading="lazy" />`
            : ''}
            ${m.actual_media_type === 'video'
            ? `<a href="${escapeHtml(m.file_url)}" target="_blank" rel="noopener" style="color:#7dd3fc; font-weight:600; display:inline-block; margin-top:4px;">▶ Play Bunny.net Video</a>`
            : ''}
            ${m.message_type === 'td_card' ? renderTDCard(m.td_payload) : ''}
            <div class="message-meta">
                <span class="expiry-timer">24h active</span>
                ${isOut ? `<span class="status-indicator ${statusClass}">${statusText}</span>` : ''}
            </div>
        </div>
    `;
}

function renderTDCard(rawPayload) {
    try {
        const data = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!data) return '';

        let bodyHtml = `<p style="font-size:0.84rem; margin-top:4px;">Stage: ${escapeHtml(data.stage)}</p>`;

        if (data.stage === 'question_selection' && Array.isArray(data.options)) {
            bodyHtml = `
                <p style="font-size:0.8rem; margin:6px 0; color:#cbd5e1;">Player picked <b>${escapeHtml((data.category || '').toUpperCase())}</b>! Pick 1 question to send:</p>
                <div style="display:flex; flex-direction:column; gap:6px;">
                    ${data.options.map(opt => `
                        <button onclick="sendTDChoice('${encodeURIComponent(opt.question_text)}')"
                            style="background:#0284c7; color:#fff; border:none; padding:7px 10px; border-radius:6px; text-align:left; cursor:pointer; font-size:0.82rem;">
                            ${escapeHtml(opt.question_text)}
                        </button>
                    `).join('')}
                </div>
            `;
        } else if (data.stage === 'pending_approval') {
            bodyHtml = `
                <p style="font-size:0.84rem; margin:6px 0;">User marked challenge completed!</p>
                <div style="display:flex; gap:8px;">
                    <button onclick="submitTDApproval(true)" style="background:#22c55e; color:#fff; border:none; padding:6px 12px; border-radius:6px; cursor:pointer; font-weight:600;">Approve</button>
                    <button onclick="submitTDApproval(false)" style="background:#ef4444; color:#fff; border:none; padding:6px 12px; border-radius:6px; cursor:pointer; font-weight:600;">Reject</button>
                </div>
            `;
        }

        return `
            <div style="background:rgba(0,0,0,0.3); padding:10px; border-radius:8px; margin-top:6px; border-left:3px solid var(--accent-amber);">
                <strong style="color:var(--accent-amber); font-size:0.78rem; letter-spacing:0.5px;">TRUTH OR DARE</strong>
                ${bodyHtml}
            </div>
        `;
    } catch (_) {
        return '';
    }
}

async function sendTDChoice(encodedText) {
    const questionText = decodeURIComponent(encodedText);
    await adminFetch('/api/truth-dare/turn/action', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            session_id: 1,
            sender_type: 'admin',
            sender_id: currentProfileId,
            action: 'question_chosen',
            payload: { question_text: questionText }
        })
    });
}

async function submitTDApproval(approved) {
    await adminFetch('/api/truth-dare/turn/action', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            session_id: 1,
            sender_type: 'admin',
            sender_id: currentProfileId,
            action: approved ? 'turn_approved' : 'turn_rejected',
            payload: {}
        })
    });
}

function renderSingleMessage(m) {
    if (document.getElementById(`msg-${m.id}`)) return;
    const feed = document.getElementById('messageFeed');
    const emptyState = feed.querySelector('.chat-empty-state');
    if (emptyState) emptyState.remove();

    feed.insertAdjacentHTML('beforeend', renderMessageHtml(m));
    scrollFeedToBottom(true);
}

async function sendTextMessage() {
    const input = document.getElementById('msgInput');
    const text = input.value.trim();
    if (!text || !currentConversationId) return;

    input.value = '';
    input.focus();
    socket.emit('typing', { conversation_id: currentConversationId, is_typing: false });

    await adminFetch('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            sender_type: 'admin',
            sender_id: currentProfileId,
            message_text: text
        })
    });
}

async function uploadVoiceMessage() {
    const fileInput = document.getElementById('audioFile');
    if (!fileInput.files[0] || !currentConversationId) {
        alert('Please select a conversation first.');
        fileInput.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('audio', fileInput.files[0]);
    formData.append('conversation_id', currentConversationId);
    formData.append('sender_type', 'admin');
    formData.append('sender_id', currentProfileId);

    toggleMediaTray(false);
    const res = await adminFetch('/api/messages/send-audio', {
        method: 'POST',
        body: formData
    });

    if (res && !res.ok) {
        const err = await res.json();
        alert('Failed to send voice: ' + (err.error || 'Unknown error'));
    }
    fileInput.value = '';
}

async function uploadProtectedPhoto() {
    const fileInput = document.getElementById('photoFile');
    const ads = document.getElementById('photoAdsCount').value;
    if (!fileInput.files[0] || !currentConversationId) {
        if (!currentConversationId) alert('Please select a conversation first.');
        fileInput.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('photo', fileInput.files[0]);
    formData.append('conversation_id', currentConversationId);
    formData.append('sender_profile_id', currentProfileId);
    formData.append('recipient_user_id', currentAppUserId);
    formData.append('required_ads', ads);

    toggleMediaTray(false);
    const res = await adminFetch('/api/media/upload-photo', { method: 'POST', body: formData });
    if (!res || !res.ok) {
        fileInput.value = '';
        return alert('Failed to upload photo');
    }
    const data = await res.json();

    await adminFetch('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            sender_type: 'admin',
            sender_id: currentProfileId,
            message_type: 'photo',
            media_id: data.media_id,
            message_text: ads > 0 ? `Locked Photo (${ads} Ads to unlock)` : 'Photo sent'
        })
    });

    fileInput.value = '';
}

async function promptBunnyVideo() {
    if (!currentConversationId) return alert('Select a conversation first');
    const url = prompt(
        'Enter Bunny.net Video Stream URL:',
        'https://player.mediadelivery.net/play/843795/227c2740-4ebb-4a40-ad23-8133b2e7a54b'
    );
    if (!url) return;
    const ads = prompt('Required Rewarded Ads (0 to 10):', '2');

    toggleMediaTray(false);
    const res = await adminFetch('/api/media/attach-video', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            sender_profile_id: currentProfileId,
            recipient_user_id: currentAppUserId,
            video_url: url,
            required_ads: ads
        })
    });
    if (!res || !res.ok) return alert('Failed to attach video');
    const data = await res.json();

    await adminFetch('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            sender_type: 'admin',
            sender_id: currentProfileId,
            message_type: 'video',
            media_id: data.media_id,
            message_text: ads > 0 ? `Locked Video (${ads} Ads to unlock)` : 'Video sent'
        })
    });
}

function startInChatTD() {
    if (!currentConversationId) return alert('Select a conversation first');
    adminFetch('/api/truth-dare/session/request', {
        method: 'POST',
        body: JSON.stringify({
            conversation_id: currentConversationId,
            app_user_id: currentAppUserId,
            admin_profile_id: currentProfileId
        })
    });
}