<!DOCTYPE html>
<html lang="en">

<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Manage Channels | Arena Games Admin</title>
  <link rel="stylesheet" href="css/style.css">
  <style>
    .badge.public { background: rgba(34, 197, 94, 0.2); color: #22c55e; }
    .badge.private { background: rgba(245, 158, 11, 0.2); color: #f59e0b; }
    .badge.game { background: rgba(56, 189, 248, 0.2); color: #38bdf8; }
    .badge.channel_link { background: rgba(168, 85, 247, 0.2); color: #c084fc; }
    .badge.photo { background: rgba(34, 197, 94, 0.18); color: #4ade80; }
    .badge.video { background: rgba(244, 63, 94, 0.18); color: #fb7185; }
    .badge.text { background: rgba(148, 163, 184, 0.2); color: #cbd5e1; }

    .section-subhint {
      font-size: 0.82rem;
      color: var(--text-muted);
      margin-top: -0.55rem;
      margin-bottom: 1rem;
    }

    .field-group {
      flex: 1 1 220px;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .field-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--text-muted);
      letter-spacing: 0.3px;
    }

    .upload-box {
      width: 100%;
      background: var(--bg-primary);
      border: 1px dashed rgba(56, 189, 248, 0.35);
      border-radius: var(--radius-sm);
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .upload-preview {
      display: none;
      max-width: 180px;
      max-height: 110px;
      border-radius: var(--radius-sm);
      object-fit: cover;
      border: 1px solid var(--border-color);
    }

    .table-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }

    .table-header-row h3 {
      margin-bottom: 0;
    }

    .table-search {
      flex: 0 1 260px;
      min-width: 180px;
      background: var(--bg-primary);
      border: 1px solid var(--border-color);
      border-radius: var(--radius-sm);
      padding: 0.52rem 0.85rem;
      color: var(--text-primary);
      font-size: 0.85rem;
      outline: none;
    }

    .table-search:focus {
      border-color: var(--accent-blue);
    }

    .post-thumb {
      width: 52px;
      height: 38px;
      object-fit: cover;
      border-radius: 6px;
      border: 1px solid var(--border-color);
      display: block;
    }

    .btn-delete {
      background: var(--accent-red);
      color: #fff;
      border: none;
      padding: 0.42rem 0.8rem;
      border-radius: 6px;
      cursor: pointer;
      font-size: 0.8rem;
      font-weight: 700;
      white-space: nowrap;
      transition: background-color 0.15s ease;
    }

    .btn-delete:hover {
      background: #dc2626;
    }

    @media (max-width: 600px) {
      .table-search {
        flex: 1 1 100%;
      }
    }
  </style>
</head>

<body>
  <div class="app-layout">
    <header class="mobile-topbar">
      <button class="mobile-toggle-btn" onclick="toggleSidebar()" aria-label="Open menu">☰</button>
      <div class="mobile-topbar-title">CHANNELS</div>
      <div style="width: 38px;"></div>
    </header>

    <aside class="sidebar" id="appSidebar">
      <div class="logo">
        <span>ARENA GAMES</span>
        <button class="sidebar-close-btn" onclick="toggleSidebar(false)" aria-label="Close menu">&times;</button>
      </div>
      <nav>
        <a href="dashboard.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          Messages
        </a>
        <a href="stories.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
          Stories
        </a>
        <a href="profiles.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          Personas
        </a>
        <a href="notifications.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          Notifications
        </a>
        <a href="truth-dare.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          T&amp;D Bank
        </a>
        <a href="channels.html" class="active">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
          Channels
        </a>
        <a href="users.html">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          Users
        </a>
        <a href="#" class="logout-link" onclick="logout()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          Logout
        </a>
      </nav>
    </aside>

    <main class="content-area">
      <header class="persona-bar">
        <h2>Channel Broadcasting, Games &amp; Links</h2>
      </header>

      <div class="page-body">
        <!-- 1. Create Public or Private Channel -->
        <section class="form-card">
          <h3>Create New Channel</h3>
          <p class="section-subhint">Launch public broadcast channels or private invite-only channels.</p>
          <form id="createChannelForm" onsubmit="handleCreateChannel(event)">
            <div class="form-row">
              <div class="field-group">
                <label class="field-label" for="channelName">Channel Name</label>
                <input type="text" id="channelName" placeholder="e.g. Arena Official" required />
              </div>
              <div class="field-group">
                <label class="field-label" for="channelSlug">Unique Slug</label>
                <input type="text" id="channelSlug" placeholder="e.g. arena_official" required />
              </div>
              <div class="field-group">
                <label class="field-label" for="channelVisibility">Visibility</label>
                <select id="channelVisibility">
                  <option value="public">Public (Visible in Channels List)</option>
                  <option value="private">Private (Hidden, Search / Link Only)</option>
                </select>
              </div>
            </div>
            <div class="form-row">
              <div class="field-group">
                <label class="field-label" for="channelDesc">Description</label>
                <input type="text" id="channelDesc" placeholder="Channel Description..." />
              </div>
            </div>
            <button type="submit" id="createChannelBtn">Publish Channel</button>
          </form>
        </section>

        <!-- 2. Publish Post (Text, Photo, Video, Game, or Attach Channel) -->
        <section class="form-card">
          <h3>Publish Post to Channel</h3>
          <p class="section-subhint">Send announcements, media, playable games, or cross-promote another channel.</p>
          <form id="createPostForm" onsubmit="handlePublishPost(event)">
            <div class="form-row">
              <div class="field-group">
                <label class="field-label" for="channelSelect">Target Channel</label>
                <select id="channelSelect" required></select>
              </div>
              <div class="field-group">
                <label class="field-label" for="postType">Post Type</label>
                <select id="postType" onchange="togglePostInputs(this.value)">
                  <option value="text">Text Only</option>
                  <option value="photo">Photo Post</option>
                  <option value="video">Bunny.net Video</option>
                  <option value="game">🎮 Game Post (Title + Image + Link)</option>
                  <option value="channel_link">🔗 Attach / Promote Channel (Banner + Open Channel)</option>
                </select>
              </div>
            </div>

            <!-- Game Specific Inputs -->
            <div class="form-row" id="gameFieldsRow" style="display: none;">
              <div class="field-group">
                <label class="field-label" for="gameTitle">Game Title</label>
                <input type="text" id="gameTitle" placeholder="e.g. Subway Runner" />
              </div>
              <div class="field-group">
                <label class="field-label" for="gameUrl">Game Play Link</label>
                <input type="url" id="gameUrl" placeholder="https://..." />
              </div>
            </div>

            <!-- Attach Other Channel Specific Inputs -->
            <div class="form-row" id="channelLinkFieldsRow" style="display: none;">
              <div class="field-group">
                <label class="field-label" for="promoTitle">Promo Title</label>
                <input type="text" id="promoTitle" placeholder="e.g. Play new game on this channel!" />
              </div>
              <div class="field-group">
                <label class="field-label" for="targetChannelSelect">Channel to Promote</label>
                <select id="targetChannelSelect"></select>
              </div>
            </div>

            <!-- Caption / Short Description -->
            <div class="form-row">
              <div class="field-group" style="flex: 2 1 280px;">
                <label class="field-label" for="postCaption">Caption / Short Description</label>
                <input type="text" id="postCaption" placeholder="Write caption or short description..." required />
              </div>
              <div class="field-group" style="flex: 1 1 180px;">
                <label class="field-label" for="postAds">Required Ads (0 = Free)</label>
                <input type="number" id="postAds" placeholder="0" value="0" min="0" max="10" />
              </div>
            </div>

            <!-- Image Upload (For Photo Post, Game Cover, or Channel Banner) -->
            <div class="form-row" id="photoInputRow" style="display: none;">
              <div class="upload-box">
                <label class="field-label" id="imageUploadLabel" for="postPhoto">Upload Image:</label>
                <input type="file" id="postPhoto" accept="image/*" onchange="previewPostImage(this)" style="border:none; padding:0; background:transparent;" />
                <img id="postImagePreview" class="upload-preview" alt="Selected preview" />
              </div>
            </div>

            <!-- Bunny.net Video Link -->
            <div class="form-row" id="videoInputRow" style="display: none;">
              <div class="field-group">
                <label class="field-label" for="postBunnyUrl">Bunny.net Video URL</label>
                <input type="url" id="postBunnyUrl" placeholder="https://player.mediadelivery.net/play/..." />
              </div>
            </div>

            <button type="submit" id="publishPostBtn">Broadcast Post</button>
          </form>
        </section>

        <!-- 3. Active Channels Table -->
        <section class="table-container">
          <h3>Active Broadcast Channels</h3>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Visibility</th>
                  <th>Followers</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody id="channelsTableBody"></tbody>
            </table>
          </div>
        </section>

        <!-- 4. Manage & Delete Published Channel Posts -->
        <section class="table-container">
          <div class="table-header-row">
            <h3>Manage Published Channel Posts</h3>
            <input type="text" id="postFilterInput" class="table-search" placeholder="Filter by channel, type, or text..." oninput="renderPostsTable()" />
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Type</th>
                  <th>Title / Caption</th>
                  <th>Target / Media</th>
                  <th>Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="postsTableBody"></tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  </div>

  <script src="js/auth-guard.js"></script>
  <script>
    let allPostsCache = [];

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function previewPostImage(input) {
      const preview = document.getElementById('postImagePreview');
      if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = (e) => {
          preview.src = e.target.result;
          preview.style.display = 'block';
        };
        reader.readAsDataURL(input.files[0]);
      } else {
        preview.src = '';
        preview.style.display = 'none';
      }
    }

    async function loadChannels() {
      const res = await adminFetch('/api/channels?include_private=true');
      if (!res || !res.ok) return;
      const channels = await res.json();

      const optionsHtml = channels.map(c =>
        `<option value="${c.id}">${escapeHtml(c.name)} (${c.visibility === 'private' ? '🔒 Private' : 'Public'})</option>`
      ).join('');

      document.getElementById('channelSelect').innerHTML = optionsHtml;
      document.getElementById('targetChannelSelect').innerHTML = optionsHtml;

      const tbody = document.getElementById('channelsTableBody');
      if (channels.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">No channels created yet.</td></tr>';
        return;
      }

      tbody.innerHTML = channels.map(c => `
        <tr>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td>@${escapeHtml(c.slug)}</td>
          <td><span class="badge ${escapeHtml(c.visibility || 'public')}">${escapeHtml((c.visibility || 'public').toUpperCase())}</span></td>
          <td>${c.followers_count || 0} followers</td>
          <td><span class="badge active">${escapeHtml(c.status)}</span></td>
        </tr>
      `).join('');
    }

    async function loadAllPosts() {
      const res = await adminFetch('/api/channels/all-posts');
      if (!res || !res.ok) return;
      allPostsCache = await res.json();
      renderPostsTable();
    }

    function renderPostsTable() {
      const tbody = document.getElementById('postsTableBody');
      const query = (document.getElementById('postFilterInput')?.value || '').trim().toLowerCase();

      const posts = query
        ? allPostsCache.filter(p =>
            (p.channel_name || '').toLowerCase().includes(query) ||
            (p.post_type || '').toLowerCase().includes(query) ||
            (p.game_title || '').toLowerCase().includes(query) ||
            (p.caption || '').toLowerCase().includes(query) ||
            (p.target_channel_name || '').toLowerCase().includes(query)
          )
        : allPostsCache;

      if (posts.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#94a3b8;">
          ${query ? 'No matching posts found.' : 'No posts published yet.'}
        </td></tr>`;
        return;
      }

      tbody.innerHTML = posts.map(p => {
        const displayTitle = p.game_title ? `<strong>${escapeHtml(p.game_title)}</strong><br/>` : '';
        const targetInfo = p.post_type === 'channel_link'
          ? `🔗 &rarr; <b>${escapeHtml(p.target_channel_name || 'Deleted Channel')}</b>`
          : (p.media_url ? `<img src="${escapeHtml(p.media_url)}" class="post-thumb" loading="lazy" />` : '-');

        return `
          <tr>
            <td><strong>${escapeHtml(p.channel_name)}</strong></td>
            <td><span class="badge ${escapeHtml(p.post_type)}">${escapeHtml((p.post_type || '').toUpperCase())}</span></td>
            <td style="max-width:260px;">${displayTitle}<span style="color:#cbd5e1; font-size:0.84rem;">${escapeHtml(p.caption || '')}</span></td>
            <td>${targetInfo}</td>
            <td style="font-size:0.8rem; color:#94a3b8; white-space:nowrap;">${new Date(p.created_at).toLocaleString()}</td>
            <td>
              <button class="btn-delete" onclick="deletePost(${p.id})">Delete</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    function togglePostInputs(type) {
      const showPhoto = (type === 'photo' || type === 'game' || type === 'channel_link');
      const showGame = (type === 'game');
      const showChannelLink = (type === 'channel_link');
      const showVideo = (type === 'video');

      document.getElementById('photoInputRow').style.display = showPhoto ? 'flex' : 'none';
      document.getElementById('gameFieldsRow').style.display = showGame ? 'flex' : 'none';
      document.getElementById('channelLinkFieldsRow').style.display = showChannelLink ? 'flex' : 'none';
      document.getElementById('videoInputRow').style.display = showVideo ? 'flex' : 'none';

      if (showGame) {
        document.getElementById('imageUploadLabel').innerText = 'Upload Game Cover Image:';
        document.getElementById('postCaption').placeholder = 'Short game description...';
      } else if (showChannelLink) {
        document.getElementById('imageUploadLabel').innerText = 'Upload Channel Banner Image:';
        document.getElementById('postCaption').placeholder = 'Short description (e.g. Join to play new games!)...';
      } else {
        document.getElementById('imageUploadLabel').innerText = 'Upload Photo:';
        document.getElementById('postCaption').placeholder = 'Write caption or announcement...';
      }

      document.getElementById('gameTitle').required = showGame;
      document.getElementById('gameUrl').required = showGame;
      document.getElementById('promoTitle').required = showChannelLink;
    }

    async function handleCreateChannel(e) {
      e.preventDefault();
      const btn = document.getElementById('createChannelBtn');
      const name = document.getElementById('channelName').value.trim();
      const slug = document.getElementById('channelSlug').value.trim();
      const description = document.getElementById('channelDesc').value.trim();
      const visibility = document.getElementById('channelVisibility').value;

      btn.disabled = true;
      btn.innerText = 'Publishing...';

      try {
        const res = await adminFetch('/api/channels/create', {
          method: 'POST',
          body: JSON.stringify({ name, slug, description, visibility })
        });

        if (res && res.ok) {
          document.getElementById('createChannelForm').reset();
          loadChannels();
        } else {
          const err = await res.json();
          alert(err.error || 'Failed to create channel');
        }
      } finally {
        btn.disabled = false;
        btn.innerText = 'Publish Channel';
      }
    }

    async function handlePublishPost(e) {
      e.preventDefault();
      const btn = document.getElementById('publishPostBtn');
      const channelId = document.getElementById('channelSelect').value;
      const postType = document.getElementById('postType').value;
      const caption = document.getElementById('postCaption').value;
      const ads = document.getElementById('postAds').value;

      const formData = new FormData();
      formData.append('post_type', postType);
      formData.append('caption', caption);
      formData.append('required_ads', ads);
      formData.append('ads_enabled', ads > 0);

      if (postType === 'game') {
        formData.append('game_title', document.getElementById('gameTitle').value.trim());
        formData.append('game_url', document.getElementById('gameUrl').value.trim());
      } else if (postType === 'channel_link') {
        formData.append('game_title', document.getElementById('promoTitle').value.trim());
        formData.append('target_channel_id', document.getElementById('targetChannelSelect').value);
      }

      if (postType === 'photo' || postType === 'game' || postType === 'channel_link') {
        const file = document.getElementById('postPhoto').files[0];
        if (file) formData.append('media_file', file);
      } else if (postType === 'video') {
        formData.append('bunny_video_url', document.getElementById('postBunnyUrl').value);
      }

      btn.disabled = true;
      btn.innerText = 'Broadcasting...';

      try {
        const res = await adminFetch(`/api/channels/${channelId}/posts`, { method: 'POST', body: formData });
        if (res && res.ok) {
          alert('Post published successfully!');
          document.getElementById('createPostForm').reset();
          previewPostImage({ files: [] });
          togglePostInputs('text');
          loadAllPosts();
        } else {
          const err = await res.json();
          alert('Error publishing post: ' + (err.error || 'Unknown error'));
        }
      } finally {
        btn.disabled = false;
        btn.innerText = 'Broadcast Post';
      }
    }

    async function deletePost(postId) {
      if (!confirm('Are you sure you want to permanently delete this post?')) return;
      const res = await adminFetch(`/api/channels/posts/${postId}`, { method: 'DELETE' });
      if (res && res.ok) {
        loadAllPosts();
      } else {
        alert('Failed to delete post.');
      }
    }

    window.onload = () => {
      loadChannels();
      loadAllPosts();
    };
  </script>
</body>

</html>
