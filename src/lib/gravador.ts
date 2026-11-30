/**
 * Gravação de áudio para o WhatsApp.
 * O navegador grava no formato dele (Chrome: WebM/Opus; Safari: MP4/AAC), que o WhatsApp nem sempre aceita.
 * Por isso, ao parar, o áudio é decodificado e convertido para MP3 mono (aceito pela Meta) aqui mesmo.
 */
export class Gravador {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private partes: Blob[] = [];

  static suportado(): boolean {
    return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
  }

  async iniciar(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    this.partes = [];
    this.recorder = new MediaRecorder(this.stream);
    this.recorder.ondataavailable = (e) => e.data.size && this.partes.push(e.data);
    this.recorder.start(250);
  }

  /** Para e devolve o MP3. */
  async parar(): Promise<Blob> {
    const recorder = this.recorder;
    if (!recorder) throw new Error("Nada sendo gravado.");
    await new Promise<void>((ok) => {
      recorder.onstop = () => ok();
      recorder.stop();
    });
    this.desligarMicrofone();
    const gravado = new Blob(this.partes, { type: recorder.mimeType });
    return paraMp3(gravado);
  }

  cancelar() {
    try {
      this.recorder?.stop();
    } catch {
      /* já parado */
    }
    this.desligarMicrofone();
    this.partes = [];
  }

  private desligarMicrofone() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
  }
}

async function paraMp3(gravado: Blob): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const contexto = new AudioContext();
  try {
    const audio = await contexto.decodeAudioData(await gravado.arrayBuffer());
    // mono: média dos canais
    const n = audio.length;
    const mono = new Float32Array(n);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const canal = audio.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i]! += canal[i]! / audio.numberOfChannels;
    }
    const pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) pcm[i] = Math.max(-1, Math.min(1, mono[i]!)) * 0x7fff;
    const encoder = new Mp3Encoder(1, audio.sampleRate, 64);
    const pedacos: Uint8Array[] = [];
    for (let i = 0; i < n; i += 1152) pedacos.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
    pedacos.push(encoder.flush());
    return new Blob(pedacos.map((p) => new Uint8Array(p)), { type: "audio/mpeg" });
  } finally {
    void contexto.close();
  }
}
