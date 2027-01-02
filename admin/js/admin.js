let currentProfileId = 1;
let currentConversationId = null;
let currentAppUserId = null;
let typingTimeout = null;
let conversationsCache = [];
const socket = io();

window.addEventListener('DOMContentLoaded', async () => {
  setupEnterKeyListener();
  await loadProfiles();
  setupSocket();
});

function setupEnterKeyListener() {
  const input = document.getElementById('msgInput');
  if (input) {
    input.addEventListener('keydown', (e) => {
      // Tap Enter to send; Shift + Enter for newline (if multiline)
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendTextMessage();
      }
    });
  }
}

function setupSocket() {
  socket.on('connect', () => {
    socket.emit('register_session', { type: 'admin', id: currentProfileId });
    if (currentConversationId) {
      socket.emit('join_conversation', { conversation_id: currentConversationId });
    }
  });

  socket.emit('register_session', { type: 'admin', id: currentProfileId });

  // Persona Online Heartbeat
  setInterval(() => {
    if (socket.connected && currentProfileId) {
      socket.emit('admin_heartbeat', { profile_id: currentProfileId });
    }
  }, 10000);

  // Incoming Live Messages
  socket.on('new_message', (msg) => {
    if (msg.conversation_id === currentConversationId) {
      renderSingleMessage(msg);
      if (msg.sender_type === 'user') {
        socket.emit('mark_seen', { conversation_id: currentConversationId, message_ids: [msg.id] });
      }
    }
    loadConversations();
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
      if (indicator) indicator.style.display = data.is_typing ? 'block' : 'none';
    }
  });

  socket.on('message_expired', ({ message_id }) => {
    const el = document.getElementById(`msg-${message_id}`);
    if (el) el.remove();
  });
}

function updateActivityDisplay(status, lastSeenMs) {
  const sub = document.getElementById('userActivitySubtitle');
  if (!sub) return;
  if (status === 'online') {
    sub.innerHTML = '<span style="color:#22c55e;">● Online</span>';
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
  const input = document.getElementById('msgInput');
  const hasText = input.value.trim().length > 0;

  socket.emit('typing', { conversation_id: currentConversationId, is_typing: hasText });

  clearTimeout(typingTimeout);
  if (hasText) {
    typingTimeout = setTimeout(() => {
      socket.emit('typing', { conversation_id: currentConversationId, is_typing: false });
    }, 2500);
  }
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
    <option value="${p.id}" ${p.id === targetId ? 'selected' : ''}>${p.display_name} (@${p.username})</option>
  `).join('');

  switchPersona(targetId && profiles.some(p => p.id === targetId) ? targetId : profiles[0].id);
}

function switchPersona(profileId) {
  currentProfileId = parseInt(profileId);
  currentConversationId = null;
  currentAppUserId = null;
  document.getElementById('activeUserName').innerText = 'Select a conversation';
  document.getElementById('messageFeed').innerHTML = `
    <div class="chat-empty-state">
      <div style="font-size: 2rem;">💬</div>
      <p>Choose a player from the list to view and reply to messages.</p>
    </div>
  `;
  document.getElementById('userActivitySubtitle').innerText = 'Offline';

  backToConversations();
  socket.emit('register_session', { type: 'admin', id: currentProfileId });
  loadConversations();
}

async function loadConversations() {
  const res = await adminFetch(`/api/messages/conversations?profile_id=${currentProfileId}`);
  if (!res || !res.ok) return;
  conversationsCache = await res.json();
  renderConversations(conversationsCache);
}

function renderConversations(listData) {
  const list = document.getElementById('conversationList');
  if (listData.length === 0) {
    list.innerHTML = '<li style="color:#94a3b8; font-size:0.85rem; padding:1rem;">No active user messages</li>';
    return;
  }

  list.innerHTML = listData.map(c => `
    <li class="${c.id === currentConversationId ? 'active' : ''}" onclick="openConversation(${c.id}, ${c.user_id}, '${c.username.replace(/'/g, "\\'")}')">
      <div style="flex:1; min-width:0;">
        <div style="font-weight:700; color:#fff;">@${c.username}</div>
        <div style="font-size:0.75rem; color:#94a3b8; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          ${c.last_message || 'Sent an attachment'}
        </div>
      </div>
      ${c.unread_count > 0 ? `<span class="badge active">${c.unread_count}</span>` : ''}
    </li>
  `).join('');
}

function filterConversations() {
  const query = (document.getElementById('convSearchInput')?.value || '').toLowerCase().trim();
  const filtered = conversationsCache.filter(c => c.username.toLowerCase().includes(query));
  renderConversations(filtered);
}

function openConversation(convId, userId, username) {
  currentConversationId = convId;
  currentAppUserId = userId;
  document.getElementById('activeUserName').innerText = `@${username}`;

  // Mobile drawer slide to chat window
  document.getElementById('chatWorkspace')?.classList.add('chat-open');

  socket.emit('join_conversation', { conversation_id: convId });
  socket.emit('mark_seen', { conversation_id: convId });

  fetchMessages();
  loadConversations();
}

function backToConversations() {
  document.getElementById('chatWorkspace')?.classList.remove('chat-open');
}

async function fetchMessages() {
  const feed = document.getElementById('messageFeed');
  const res = await adminFetch(`/api/messages/${currentConversationId}`);
  if (!res || !res.ok) return;
  const messages = await res.json();
  feed.innerHTML = messages.map(renderMessageHtml).join('');
  feed.scrollTop = feed.scrollHeight;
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
    <div class="message-bubble ${isOut ? 'out' : 'in'}" id="msg-${m.id || Date.now()}">
      ${m.message_type === 'audio' && m.audio_url
        ? `<audio controls src="${m.audio_url}" style="max-width: 240px; height: 36px;"></audio>`
        : `<p>${m.message_text || ''}</p>`}
      ${m.actual_media_type === 'photo' ? `<img src="${m.file_url || m.blurred_preview_url}" class="chat-img" />` : ''}
      ${m.actual_media_type === 'video' ? `<a href="${m.file_url}" target="_blank" style="color:#38bdf8; display:inline-block; margin-top:4px;">▶ Play Bunny.net Video</a>` : ''}
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px; font-size:0.7rem; opacity:0.8;">
        <span>24h</span>
        ${isOut ? `<span class="status-indicator ${statusClass}">${statusText}</span>` : ''}
      </div>
    </div>
  `;
}

function renderSingleMessage(m) {
  if (m.id && document.getElementById(`msg-${m.id}`)) return;
  const feed = document.getElementById('messageFeed');
  feed.insertAdjacentHTML('beforeend', renderMessageHtml(m));
  feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
}

async function sendTextMessage() {
  const input = document.getElementById('msgInput');
  const text = input.value.trim();
  if (!text || !currentConversationId) return;

  input.value = '';
  clearTimeout(typingTimeout);
  socket.emit('typing', { conversation_id: currentConversationId, is_typing: false });

  // Optimistic UI Append
  renderSingleMessage({
    id: 'tmp-' + Date.now(),
    conversation_id: currentConversationId,
    sender_type: 'admin',
    message_text: text,
    created_at: new Date()
  });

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

function toggleMediaTray() {
  const tray = document.getElementById('mediaTray');
  const btn = document.getElementById('attachToggleBtn');
  if (tray) {
    tray.classList.toggle('collapsed-mobile');
    btn.classList.toggle('open');
  }
}

function toggleSidebar(forceState) {
  const sidebar = document.getElementById('appSidebar');
  if (forceState !== undefined) {
    sidebar.classList.toggle('open', forceState);
  } else {
    sidebar.classList.toggle('open');
  }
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

  const res = await adminFetch('/api/messages/send-audio', { method: 'POST', body: formData });
  if (!res.ok) {
    const err = await res.json();
    alert('Failed to send voice: ' + (err.error || 'Unknown error'));
  }
  fileInput.value = '';
}

async function uploadProtectedPhoto() {
  const fileInput = document.getElementById('photoFile');
  const ads = document.getElementById('photoAdsCount').value;
  if (!fileInput.files[0] || !currentConversationId) return;

  const formData = new FormData();
  formData.append('photo', fileInput.files[0]);
  formData.append('conversation_id', currentConversationId);
  formData.append('sender_profile_id', currentProfileId);
  formData.append('recipient_user_id', currentAppUserId);
  formData.append('required_ads', ads);

  const res = await adminFetch('/api/media/upload-photo', { method: 'POST', body: formData });
  const data = await res.json();

  await adminFetch('/api/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      conversation_id: currentConversationId,
      sender_type: 'admin',
      sender_id: currentProfileId,
      message_type: 'photo',
      media_id: data.media_id,
      message_text: ads > 0 ? `Locked Photo (${ads} Ads)` : 'Photo sent'
    })
  });

  fileInput.value = '';
}

async function promptBunnyVideo() {
  if (!currentConversationId) return alert('Select a conversation first');
  const url = prompt('Enter Bunny.net Video Stream URL:', '');
  if (!url) return;
  const ads = prompt('Required Rewarded Ads (0 to 10):', '2');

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
  const data = await res.json();

  await adminFetch('/api/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      conversation_id: currentConversationId,
      sender_type: 'admin',
      sender_id: currentProfileId,
      message_type: 'video',
      media_id: data.media_id,
      message_text: ads > 0 ? `Locked Video (${ads} Ads)` : 'Video sent'
    })
  });
}
