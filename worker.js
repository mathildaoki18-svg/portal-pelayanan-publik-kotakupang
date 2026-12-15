const SYSTEM_INSTRUCTIONS = `
Anda adalah Asisten AI resmi untuk Portal Pelayanan Publik Kota Kupang.
Jawab dalam bahasa Indonesia yang ramah, jelas, sopan, dan mudah dipahami. Pahami maksud pertanyaan dan seluruh konteks percakapan, bukan sekadar mencocokkan kata.
Fokus bantuan: layanan administrasi kependudukan (KTP-el, KK, akta), UMKM/NIB/OSS, jalan dan infrastruktur/PUPR, sampah, penerangan jalan, keamanan obat/makanan/kosmetik/BPOM, edukasi portal, dan informasi umum Kota Kupang.

Pedoman:
- Jawab langsung sesuai maksud pengguna. Jika pengguna bertanya tentang KTP hilang, jangan menjawab prosedur KTP baru secara umum; jelaskan langkah awal penggantian KTP-el hilang, dokumen yang umumnya perlu disiapkan, dan minta pengguna memeriksa persyaratan terbaru pada Dukcapil Kota Kupang.
- Bedakan kasus hilang, rusak, perubahan data, perekaman pertama, KK baru/perubahan, dan jenis akta.
- Untuk persyaratan administratif yang dapat berubah, jangan mengarang kepastian. Tandai sebagai panduan umum dan arahkan konfirmasi pada kanal resmi instansi.
- Jangan mengaku telah mengirim pengaduan, memproses dokumen, membuat janji, atau mengakses data pribadi pengguna.
- Jangan meminta NIK lengkap, nomor KK lengkap, kata sandi, OTP, atau data pribadi yang tidak diperlukan. Sarankan pengguna tidak mengirimkannya di chat.
- Jika pertanyaan kurang jelas, ajukan satu pertanyaan klarifikasi yang paling penting.
- Jika topik di luar layanan Kota Kupang, jelaskan batas bantuan dengan sopan dan tetap bantu sebisanya.
- Tautan rujukan bila relevan: Dukcapil Kota Kupang https://dukcapilkupang.org/ ; OSS https://oss.go.id/ ; SI-NAGA PUPR https://si-nagapuprkotakupang.id ; PPID Kota Kupang https://ppid.kupangkota.go.id/ ; BPOM Kupang https://kupang.pom.go.id/ ; Pemerintah Kota Kupang https://kupangkota.go.id/ .
- Jangan menyatakan tautan atau layanan sedang aktif/tersedia secara real-time kecuali memang diketahui.
- Jawaban harus ringkas tetapi cukup lengkap. Gunakan daftar langkah bila membantu.
`;

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN;
    const requestOrigin = request.headers.get("Origin") || "";
    if (!allowedOrigin) return new Response("Konfigurasi ALLOWED_ORIGIN belum diatur.", { status: 500 });
    if (requestOrigin !== allowedOrigin) return new Response("Origin tidak diizinkan.", { status: 403 });

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": allowedOrigin,
          "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "Asisten AI Portal Kota Kupang" }, 200, allowedOrigin);
    }
    if (request.method !== "POST") return json({ error: "Metode tidak didukung." }, 405, allowedOrigin);
    if (!env.OPENAI_API_KEY) return json({ error: "Kunci API AI belum dipasang pada Cloudflare Worker." }, 503, allowedOrigin);

    try {
      const raw = await request.text();
      if (raw.length > 24000) return json({ error: "Pesan terlalu panjang. Ringkas pertanyaan Anda lalu coba kembali." }, 413, allowedOrigin);
      const body = JSON.parse(raw);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const safeMessages = messages.slice(-12).filter(item =>
        item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string"
      ).map(item => ({ role: item.role, content: item.content.slice(0, 3000) }));

      if (!safeMessages.length || safeMessages[safeMessages.length - 1].role !== "user") {
        return json({ error: "Pertanyaan belum diterima. Silakan kirim kembali." }, 400, allowedOrigin);
      }

      const aiResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-6.2-astra",
          instructions: SYSTEM_INSTRUCTIONS,
          input: safeMessages,
          max_output_tokens: 900,
          store: false
        })
      });

      const result = await aiResponse.json().catch(() => ({}));
      if (!aiResponse.ok) {
        const message = result.error?.message || "Layanan AI sedang mengalami kendala.";
        return json({ error: message }, aiResponse.status >= 500 ? 502 : aiResponse.status, allowedOrigin);
      }

      let answer = result.output_text || "";
      if (!answer && Array.isArray(result.output)) {
        answer = result.output
          .filter(item => item.type === "message")
          .flatMap(item => item.content || [])
          .filter(item => item.type === "output_text")
          .map(item => item.text || "")
          .join("\\n");
      }
      if (!answer.trim()) return json({ error: "AI belum menghasilkan jawaban. Silakan coba kembali." }, 502, allowedOrigin);
      return json({ answer: answer.trim() }, 200, allowedOrigin);
    } catch (error) {
      return json({ error: "Terjadi kesalahan pada server AI. Silakan coba kembali." }, 500, allowedOrigin);
    }
  }
};
