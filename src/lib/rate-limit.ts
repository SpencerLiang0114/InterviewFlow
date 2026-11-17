export function retryDelay(error: { code?: string; details?: string } | null) {
  if (error?.code !== 'PT429' || !/^[1-9]\d*$/.test(error.details ?? '')) return undefined;
  return Number(error.details);
}

export function retryWait(seconds: number) {
  if (seconds <= 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minutes`;
}

export function retryMessage(seconds: number) {
  return `Too many requests. Try again in ${retryWait(seconds)}.`;
}
