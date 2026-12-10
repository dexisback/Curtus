export function cameraErrorMessage(error: unknown): string {
  switch (error instanceof Error ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera blocked: allow it from the address bar';
    case 'NotReadableError':
    case 'AbortError':
      return 'Camera is in use by another app or tab';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera found';
    default:
      return 'Could not start your camera';
  }
}
