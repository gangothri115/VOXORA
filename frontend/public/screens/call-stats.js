(() => {
  function calculateCounterDelta(current, previous) {
    const value = Number.isFinite(Number(current)) ? Math.max(0, Number(current)) : 0;
    if (previous == null) return value;
    const prior = Number.isFinite(Number(previous)) ? Math.max(0, Number(previous)) : 0;
    return value >= prior ? value - prior : value;
  }

  function calculateBitrate(deltaBytes, elapsedSeconds) {
    if (!Number.isFinite(deltaBytes) || !Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return null;
    return Math.max(0, deltaBytes) * 8 / elapsedSeconds / 1000;
  }

  function calculateUsageMb(bytesSent, bytesReceived) {
    const sent = Number.isFinite(Number(bytesSent)) ? Math.max(0, Number(bytesSent)) : 0;
    const received = Number.isFinite(Number(bytesReceived)) ? Math.max(0, Number(bytesReceived)) : 0;
    return (sent + received) / 1048576;
  }

  globalThis.voxoraCallStats = { calculateCounterDelta, calculateBitrate, calculateUsageMb };
})();
