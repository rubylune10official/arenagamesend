// admin/js/auth-guard.js

// 1. Session check on page load
const adminToken = localStorage.getItem('arena_admin_token');
if (!adminToken && !window.location.pathname.endsWith('login.html')) {
    window.location.href = '/admin/login.html';
}

/**
 * Universal fetch wrapper that automatically appends the Bearer token
 * and redirects to login if unauthorized (401 or 403).
 */
async function adminFetch(url, options = {}) {
    const token = localStorage.getItem('arena_admin_token');
    const headers = {
        ...(options.headers || {}),
        'Authorization': `Bearer ${token}`,
    };

    if (options.body && !(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, { ...options, headers });

    if (response.status === 401 || response.status === 403) {
        localStorage.removeItem('arena_admin_token');
        localStorage.removeItem('arena_admin_info');
        alert('Session expired or unauthorized. Redirecting to login.');
        window.location.href = '/admin/login.html';
        return;
    }

    return response;
}

function logout() {
    localStorage.removeItem('arena_admin_token');
    localStorage.removeItem('arena_admin_info');
    window.location.href = '/admin/login.html';
}

/**
 * Responsive Mobile Sidebar Drawer Controller
 */
function toggleSidebar(forceOpen) {
    const sidebar = document.getElementById('appSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (!sidebar) return;

    const shouldOpen = typeof forceOpen === 'boolean'
        ? forceOpen
        : !sidebar.classList.contains('open');

    sidebar.classList.toggle('open', shouldOpen);
    if (backdrop) {
        backdrop.classList.toggle('show', shouldOpen);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Auto-inject backdrop if not manually placed in HTML
    if (document.getElementById('appSidebar') && !document.getElementById('sidebarBackdrop')) {
        const backdrop = document.createElement('div');
        backdrop.id = 'sidebarBackdrop';
        backdrop.className = 'sidebar-backdrop';
        backdrop.addEventListener('click', () => toggleSidebar(false));
        document.body.appendChild(backdrop);
    }

    // Close sidebar when pressing Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') toggleSidebar(false);
    });
});