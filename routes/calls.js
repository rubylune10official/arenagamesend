const express = require('express');
const router = express.Router();
const crypto = require('crypto');

function generateZegoToken(appId, serverSecret, userId, effectiveTimeInSeconds = 3600) {
    const createTime = Math.floor(Date.now() / 1000);
    const tokenInfo = {
        app_id: appId,
        user_id: String(userId),
        nonce: crypto.randomBytes(8).readBigUInt64BE().toString(),
        ctime: createTime,
        expire: createTime + effectiveTimeInSeconds,
        payload: ''
    };

    const plainText = JSON.stringify(tokenInfo);
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(serverSecret, 'utf8'), iv);
    let crypted = cipher.update(plainText, 'utf8', 'binary');
    crypted += cipher.final('binary');

    const bIv = Buffer.from(iv);
    const bCrypted = Buffer.from(crypted, 'binary');

    // Binary packing format specified by ZEGOCLOUD
    const buf = Buffer.alloc(28 + bIv.length + bCrypted.length);
    buf.writeBigInt64BE(BigInt(tokenInfo.expire), 0);
    buf.writeUInt16BE(bIv.length, 8);
    bIv.copy(buf, 10);
    buf.writeUInt16BE(bCrypted.length, 10 + bIv.length);
    bCrypted.copy(buf, 12 + bIv.length);

    return '04' + buf.toString('base64');
}

router.post('/get-token', (req, res) => {
    const { user_id, room_id } = req.body;
    if (!user_id || !room_id) {
        return res.status(400).json({ error: 'user_id and room_id are required' });
    }

    const appId = parseInt(process.env.ZEGO_APP_ID);
    const serverSecret = process.env.ZEGO_SERVER_SECRET;

    try {
        const token = generateZegoToken(appId, serverSecret, user_id);
        return res.json({ token, app_id: appId, room_id });
    } catch (err) {
        return res.status(500).json({ error: 'Failed to generate ZEGOCLOUD token' });
    }
});

module.exports = router;