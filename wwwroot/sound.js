export const tracks = {
  rain: { title: "Wet Neon", tempo: 106, instrument: "triangle", notes: [57, 60, 64, 60, 55, 59, 62, 59, 53, 57, 60, 57, 52, 55, 59, 55] },
  roof: { title: "Rooftop Echo", tempo: 116, instrument: "triangle", notes: [52, 52, 59, 64, 52, 55, 59, 62, 50, 50, 57, 62, 50, 53, 57, 60] },
  piano: { title: "First Light", tempo: 87, instrument: "sine", notes: [60, 64, 67, 72, 64, 67, 71, 76, 57, 60, 64, 69, 55, 59, 62, 67] },
  strings: { title: "Distant Shore", tempo: 78, instrument: "strings", notes: [57, 64, 60, 67, 55, 62, 59, 65, 53, 60, 57, 64, 52, 59, 55, 62] }
};

export function createPlayer() {
  let context;
  let playback;

  async function enable() {
    context ??= new AudioContext();
    await context.resume();
    return context.state === "running";
  }

  function stop() {
    if (!playback) return;
    for (const voice of playback.voices) voice.stop();
    playback.output.disconnect();
    clearTimeout(playback.timer);
    playback = undefined;
  }

  function play(track, onEnd) {
    stop();

    const output = context.createGain();
    output.gain.value = 0.24;
    output.connect(context.destination);

    const voices = [];
    const beat = 60 / track.tempo;
    const start = context.currentTime + 0.03;

    function note(pitch, time, duration, volume, type, attack = 0.025) {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      envelope.gain.setValueAtTime(0.0001, time);
      envelope.gain.exponentialRampToValueAtTime(volume, time + attack);
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      oscillator.connect(envelope);
      envelope.connect(output);
      oscillator.start(time);
      oscillator.stop(time + duration);
      voices.push(oscillator);
    }

    for (const [index, pitch] of track.notes.entries()) {
      const time = start + index * beat;
      if (track.instrument === "strings") {
        note(pitch, time, 1.35 * beat, 0.17, "triangle", 0.18);
      } else {
        note(pitch, time, 0.9 * beat, 0.24, track.instrument);
      }

      if (index % 4 === 0) note(pitch - 12, time, 3.8 * beat, 0.19, "sine");
    }

    const end = start + (track.notes.length + 0.5) * beat;
    const timer = setTimeout(() => {
      output.disconnect();
      playback = undefined;
      onEnd();
    }, (end - context.currentTime) * 1000);
    playback = { output, voices, timer };
  }

  return { enable, play, stop };
}
