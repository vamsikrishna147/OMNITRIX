// Load files from localStorage or initialize with default
let files = JSON.parse(localStorage.getItem('codeEditorFiles')) || {
    'welcome.js': {
        content: '// Welcome to Code Editor with MongoDB Backend!\n'
            + '// This editor supports multiple languages and cloud storage\n\n'
            + 'function greet(name) {\n'
            + '    return "Hello, " + name + "! Welcome to the code editor.";\n'
            + '}\n\n'
            + 'const message = greet("Developer");\n'
            + 'console.log(message);\n\n'
            + '// Try connecting to MongoDB Atlas to save your files!\n'
            + '// Click "Connect MongoDB" button above to get started.',
        language: 'javascript'
    }
};

let currentFile = 'welcome.js';
let isConnected = false;
let mongoConnection = null;

// Base path for backend API endpoints
const apiBase = '/api';

const codeEditor = document.getElementById('codeEditor');
const fileList = document.getElementById('fileList');
const gutter = document.getElementById('gutter');

// Save files to localStorage
function saveFilesToLocalStorage() {
    localStorage.setItem('codeEditorFiles', JSON.stringify(files));
}

// Update stats on input
codeEditor.addEventListener('input', updateStats);
codeEditor.addEventListener('input', () => renderLineNumbers());
// Sync scroll between textarea and gutter
codeEditor.addEventListener('scroll', () => {
    if (gutter) gutter.scrollTop = codeEditor.scrollTop;
});
updateStats();

// Initialize editor with current file
renderFileList();
loadFile(currentFile, files[currentFile].language);

function updateStats() {
    const content = codeEditor.value;
    const lines = content.split('\n').length;
    const chars = content.length;

    document.getElementById('lineCount').textContent = lines;
    document.getElementById('charCount').textContent = chars;
}

function renderLineNumbers() {
    if (!gutter) return;
    const content = codeEditor.value || '';
    const lines = content.split('\n').length;

    // Build line numbers
    let html = '';
    for (let i = 1; i <= lines; i++) {
        html += `<span class="line-number">${i}</span>`;
    }
    gutter.innerHTML = html;

    // Keep gutter scroll in sync
    gutter.scrollTop = codeEditor.scrollTop;
}

function changeLanguage() {
    const lang = document.getElementById('languageSelect').value;
    document.getElementById('currentLang').textContent = lang.charAt(0).toUpperCase() + lang.slice(1);

    if (files[currentFile]) {
        files[currentFile].language = lang;
        saveFilesToLocalStorage();
    }
}

function openConnectionModal() {
    document.getElementById('connectionModal').classList.add('active');
}

function closeConnectionModal() {
    document.getElementById('connectionModal').classList.remove('active');
}

function showNotification(message, type = 'success') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => {
        notification.remove();
    }, 3000);
}

function connectMongoDB() {
    const mongoUri = document.getElementById('mongoUri').value.trim();
    const dbName = document.getElementById('dbName').value.trim();

    if (!mongoUri) {
        showNotification('Please enter MongoDB connection string', 'error');
        return;
    }

    // Attempt to notify backend about the connection (optional)
    showNotification('Attempting to connect to backend...', 'success');

    // POST to backend to establish or validate connection. If backend isn't available, fall back to local mode.
    fetch(`${apiBase}/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri: mongoUri, dbName })
    }).then(async (res) => {
        if (!res.ok) throw new Error(`Server responded ${res.status}`);
        const data = await res.json().catch(() => ({}));

        mongoConnection = { uri: mongoUri, dbName };
        isConnected = true;

        const statusEl = document.getElementById('connectionStatus');
        statusEl.className = 'connection-status connected';
        statusEl.innerHTML = '<span class="dot"></span><span>Connected</span>';

        closeConnectionModal();
        showNotification('Successfully connected to backend/MongoDB!', 'success');

        // Load files from backend database
        loadFilesFromDB();
    }).catch((err) => {
        // Backend not reachable or connection failed — still enable 'connected' state locally
        mongoConnection = { uri: mongoUri, dbName };
        isConnected = true;

        const statusEl = document.getElementById('connectionStatus');
        statusEl.className = 'connection-status connected';
        statusEl.innerHTML = '<span class="dot"></span><span>Connected (local)</span>';

        closeConnectionModal();
        showNotification('Connected locally; backend sync unavailable: ' + (err.message || err), 'error');

        // We still attempt to load files from backend, but ignore failures
        loadFilesFromDB();
    });
}

function loadFilesFromDB() {
    // Try to load files from backend API. If it fails, keep local files.
    fetch(`${apiBase}/files`).then(async (res) => {
        if (!res.ok) throw new Error(`Server responded ${res.status}`);
        const serverFiles = await res.json();

        // Expect serverFiles to be an object mapping filename -> { content, language }
        if (serverFiles && typeof serverFiles === 'object') {
            // Merge server files into local, preferring server versions
            for (const [filename, data] of Object.entries(serverFiles)) {
                files[filename] = data;
            }

            saveFilesToLocalStorage();
            renderFileList();
            // If currentFile was missing, load the first available
            if (!files[currentFile]) {
                const remaining = Object.keys(files);
                if (remaining.length) loadFile(remaining[0], files[remaining[0]].language);
            }

            showNotification('Files synced from cloud', 'success');
        }
    }).catch((err) => {
        console.warn('Failed to load files from backend:', err);
        showNotification('Could not sync files from backend', 'error');
    });
}

function saveFile() {
    if (!currentFile) {
        showNotification('No file selected', 'error');
        return;
    }

    const content = codeEditor.value;
    const language = document.getElementById('languageSelect').value;

    files[currentFile] = {
        content: content,
        language: language
    };

    // Save to localStorage
    saveFilesToLocalStorage();

    if (isConnected) {
        // Attempt to save to backend
        fetch(`${apiBase}/files`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: currentFile, content, language })
        }).then(async (res) => {
            if (!res.ok) throw new Error(`Server responded ${res.status}`);
            showNotification(`Saved ${currentFile} to backend`, 'success');
        }).catch((err) => {
            console.warn('Failed to save to backend:', err);
            showNotification(`Saved ${currentFile} locally; backend save failed`, 'error');
        });
    } else {
        showNotification(`Saved ${currentFile} locally (Connect MongoDB to sync)`, 'success');
    }
}

function createNewFile() {
    const fileName = document.getElementById('newFileName').value.trim();

    if (!fileName) {
        showNotification('Please enter a filename', 'error');
        return;
    }

    if (files[fileName]) {
        showNotification('File already exists', 'error');
        return;
    }

    // Detect language from extension
    const ext = fileName.split('.').pop().toLowerCase();
    const langMap = {
        'js': 'javascript',
        'py': 'python',
        'html': 'html',
        'css': 'css',
        'json': 'json',
        'sql': 'sql',
        'c': 'c',
        'java': 'java'
    };

    const detectedLang = langMap[ext];
    if (!detectedLang) {
        showNotification('Invalid file extension. Supported extensions: .js, .py, .html, .css, .json, .sql, .c, .java', 'error');
        return;
    }

    let initialContent = `// New ${fileName}\n`;
    if (detectedLang === 'c') {
        initialContent = `#include <stdio.h>\n\nint main() {\n    printf("Hello, World!\\n");\n    return 0;\n}\n`;
    } else if (detectedLang === 'java') {
        const className = fileName.replace('.java', '');
        initialContent = `public class ${className} {\n    public static void main(String[] args) {\n        System.out.println("Hello, World!");\n    }\n}\n`;
    }

    files[fileName] = {
        content: initialContent,
        language: detectedLang
    };

    // Save to localStorage
    saveFilesToLocalStorage();

    renderFileList();
    loadFile(fileName, detectedLang);
    document.getElementById('newFileName').value = '';
    showNotification(`Created ${fileName}`, 'success');
}

function loadFile(fileName, language) {
    // Save current file first
    if (currentFile && files[currentFile]) {
        files[currentFile].content = codeEditor.value;
        saveFilesToLocalStorage();
    }

    currentFile = fileName;
    const fileData = files[fileName];

    if (fileData) {
        codeEditor.value = fileData.content;
        document.getElementById('languageSelect').value = fileData.language;
        document.getElementById('currentFileName').textContent = fileName;
        document.getElementById('currentLang').textContent =
            fileData.language.charAt(0).toUpperCase() + fileData.language.slice(1);
        updateStats();
    }

    // Update active state by filename (don't rely on implicit `event`)
    document.querySelectorAll('.file-item').forEach(item => item.classList.remove('active'));
    const found = document.querySelector(`.file-item[data-filename="${fileName}"]`);
    if (found) found.classList.add('active');
}

function deleteFile(fileName) {
    if (confirm(`Delete ${fileName}?`)) {
        delete files[fileName];
        saveFilesToLocalStorage();

        if (currentFile === fileName) {
            const remainingFiles = Object.keys(files);
            if (remainingFiles.length > 0) {
                loadFile(remainingFiles[0], files[remainingFiles[0]].language);
            } else {
                codeEditor.value = '';
                currentFile = null;
            }
        }

        renderFileList();
        showNotification(`Deleted ${fileName}`, 'success');
    }
}

function renderFileList() {
    fileList.innerHTML = '';

    for (const fileName in files) {
        const li = document.createElement('li');
        li.className = 'file-item' + (fileName === currentFile ? ' active' : '');
        li.dataset.filename = fileName;

        const nameSpan = document.createElement('span');
        nameSpan.textContent = fileName;
        nameSpan.style.cursor = 'pointer';
        nameSpan.addEventListener('click', () => loadFile(fileName, files[fileName].language));

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-btn';
        deleteBtn.textContent = '🗑️';
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteFile(fileName);
        });

        li.appendChild(nameSpan);
        li.appendChild(deleteBtn);
        li.addEventListener('click', () => loadFile(fileName, files[fileName].language));

        fileList.appendChild(li);
    }
}

function runCode() {
    const code = codeEditor.value;
    const language = document.getElementById('languageSelect').value;

    if (language === 'javascript') {
        try {
            console.clear();
            console.log('--- Running JavaScript ---');
            eval(code);
            showNotification('Code executed! Check browser console (F12)', 'success');
        } catch (error) {
            console.error(error);
            showNotification('Error: ' + error.message, 'error');
        }
    } else if (language === 'html') {
        const newWindow = window.open();
        newWindow.document.write(code);
        showNotification('HTML opened in new window', 'success');
    } else {
        showNotification(`${language} execution requires backend server`, 'error');
    }
}

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
    // Ctrl/Cmd + S to save
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        saveFile();
    }
});
