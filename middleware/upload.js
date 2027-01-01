const multer = require('multer');
const path = require('path');
const fs = require('fs');

const photoDir = path.resolve(__dirname, '../uploads/photos');
const avatarDir = path.resolve(__dirname, '../uploads/avatars');
const audioDir = path.resolve(__dirname, '../uploads/audio');
const folderDir = path.resolve(__dirname, '../uploads/folders');
const groupDir = path.resolve(__dirname, '../uploads/groups');
const thumbDir = path.resolve(__dirname, '../uploads/thumbnails');

[photoDir, avatarDir, audioDir, folderDir, groupDir, thumbDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (file.fieldname === 'profile_picture' || file.fieldname === 'avatar') {
      cb(null, avatarDir);
    } else if (file.fieldname === 'audio') {
      cb(null, audioDir);
    } else if (file.fieldname === 'folder_photo') {
      cb(null, folderDir);
    } else if (file.fieldname === 'group_photo' || file.fieldname === 'group_media') {
      cb(null, groupDir);
    } else {
      cb(null, photoDir);
    }
  },
  filename: (req, file, cb) => {
    const defaultExt = file.fieldname === 'audio' ? '.m4a' : '.jpg';
    const ext = path.extname(file.originalname).toLowerCase() || defaultExt;
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  }
});

const imageFilter = (req, file, cb) => {
  const allowedExts = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/octet-stream'];

  if (allowedMimes.includes(file.mimetype) || allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG, and WEBP images are allowed.'), false);
  }
};

const audioFilter = (req, file, cb) => {
  const allowedExts = ['.mp3', '.m4a', '.wav', '.aac', '.ogg', '.webm'];
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (
    file.mimetype.startsWith('audio/') ||
    file.mimetype === 'video/webm' ||
    file.mimetype === 'application/octet-stream' ||
    allowedExts.includes(ext)
  ) {
    cb(null, true);
  } else {
    cb(new Error('Invalid audio format. Supported: MP3, M4A, WAV, AAC, OGG.'), false);
  }
};

const uploadImg = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 }, fileFilter: imageFilter });
const uploadAud = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 }, fileFilter: audioFilter });

function handleUploadError(uploadMiddleware) {
  return (req, res, next) => {
    uploadMiddleware(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: `Upload error: ${err.message}` });
      } else if (err) {
        return res.status(400).json({ error: err.message });
      }
      next();
    });
  };
}

module.exports = {
  uploadPhoto: handleUploadError(uploadImg.single('photo')),
  uploadAvatar: handleUploadError(uploadImg.single('profile_picture')),
  uploadChannelMedia: handleUploadError(uploadImg.single('media_file')),
  uploadFolderPhoto: handleUploadError(uploadImg.single('folder_photo')),
  uploadGroupPhoto: handleUploadError(uploadImg.single('group_photo')),
  uploadGroupMsgMedia: handleUploadError(uploadImg.single('group_media')),
  uploadAudio: handleUploadError(uploadAud.single('audio')),
};
