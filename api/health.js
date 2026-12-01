export default function handler(req, res) {
  res.status(200).json({ ok: true, service: "eflea-server", time: new Date().toISOString() });
}