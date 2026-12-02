import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
  });
}

const db = getFirestore();

function money(n) {
  return Number(n).toLocaleString('vi-VN') + 'đ';
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ success: false });

    const auth = req.headers['authorization'] || '';
    if (auth !== 'Apikey ' + process.env.SEPAY_API_KEY) return res.status(401).json({ success: false });

    const b = req.body || {};
    if (b.transferType !== 'in') return res.status(200).json({ success: true });

    const raw = String(b.code || b.content || '').toUpperCase();
    const m = raw.match(/EFLEA\s?([A-Z0-9]{6})/);
    if (!m) return res.status(200).json({ success: true });

    const logRef = db.collection('sepay_logs').doc(String(b.id));
    try {
      await logRef.create({ payload: b, matched: null, receivedAt: FieldValue.serverTimestamp() });
    } catch (e) {
      if (e.code === 6) return res.status(200).json({ success: true });
      throw e;
    }

    const snap = await db.collection('transactions')
      .where('payment.content', 'in', ['EFLEA' + m[1], 'EFLEA ' + m[1]])
      .limit(5)
      .get();

    const doc = snap.docs.find(d =>
      ['requested', 'buyer_paid'].includes(d.get('paymentStatus')) &&
      Number(b.transferAmount) >= Number(d.get('payment.amount'))
    );

    if (!doc) {
      await logRef.update({ matched: false });
      return res.status(200).json({ success: true });
    }

    const t = doc.data();
    const chatId = t.chatId || doc.id;
    const text = 'Hệ thống đã nhận ' + money(b.transferAmount) + ' qua ' + (b.gateway || 'ngân hàng') + '. Thanh toán được xác nhận tự động';
    const batch = db.batch();

    batch.update(doc.ref, {
      paymentStatus: 'confirmed',
      paidAt: FieldValue.serverTimestamp(),
      autoPaid: true,
      updatedAt: FieldValue.serverTimestamp(),
      lastActionBy: 'system'
    });

    const chatRef = db.collection('chats').doc(chatId);
    batch.set(chatRef.collection('messages').doc(), {
      senderId: t.sellerId,
      text: text,
      type: 'text',
      createdAt: FieldValue.serverTimestamp()
    });
    batch.update(chatRef, {
      lastMessage: text.length > 100 ? text.slice(0, 100) + '…' : text,
      lastSenderId: t.sellerId,
      updatedAt: FieldValue.serverTimestamp(),
      ['unread.' + t.buyerId]: FieldValue.increment(1)
    });

    [t.buyerId, t.sellerId].forEach(uid => {
      batch.set(db.collection('users').doc(uid).collection('notifications').doc(), {
        type: 'transaction',
        title: ('Giao dịch: ' + (t.productTitle || '')).slice(0, 120),
        body: text.slice(0, 300),
        chatId: chatId,
        fromUid: t.sellerId,
        read: false,
        createdAt: FieldValue.serverTimestamp()
      });
    });

    batch.update(logRef, { matched: true, transactionId: doc.id });
    await batch.commit();

    return res.status(200).json({ success: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ success: false });
  }
}
