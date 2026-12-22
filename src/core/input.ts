export interface InputSnapshot {
  forward: number;
  turn: number;
  action: boolean;
}

export function createInputController(target: Window = window) {
  const pressed = new Set<string>();

  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    pressed.add(code);
  };

  const onKeyUp = (e: KeyboardEvent) => {
    pressed.delete(e.code);
  };

  const onBlur = () => {
    pressed.clear();
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);

  return {
    read(): InputSnapshot {
      const up = pressed.has('KeyW') || pressed.has('ArrowUp') ? 1 : 0;
      const down = pressed.has('KeyS') || pressed.has('ArrowDown') ? 1 : 0;
      const left = pressed.has('KeyA') || pressed.has('ArrowLeft') ? 1 : 0;
      const right = pressed.has('KeyD') || pressed.has('ArrowRight') ? 1 : 0;
      return {
        forward: up - down,
        turn: right - left,
        action: pressed.has('Space'),
      };
    },
    dispose() {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', onBlur);
    },
  };
}
