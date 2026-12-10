export function mediaErrorMessage(
  error: unknown,
  device: 'camera' | 'microphone',
): string {
  const name = device === 'camera' ? 'Camera' : 'Microphone';
  switch (error instanceof Error ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return `${name} blocked: allow it from the address bar`;
    case 'NotReadableError':
    case 'AbortError':
      return `${name} is in use by another app or tab`;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No ${device} found`;
    default:
      return `Could not start your ${device}`;
  }
}
