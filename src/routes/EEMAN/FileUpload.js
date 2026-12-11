const express = require('express');
const path = require('path');
const createFileUploader = require('../../controllers/fileUpload.controller');

const router = express.Router();

const baseDir = path.join(process.cwd(), 'Uploads', 'EEMAN');
const virtualBase = '~/Uploads/EEMAN';
const { upload, handler } = createFileUploader({ baseDir, virtualBase });

router.post('/', upload, handler);

module.exports = router;
