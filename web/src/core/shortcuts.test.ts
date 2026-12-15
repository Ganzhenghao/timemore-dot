// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  DoublePressMatcher,
  createDefaultShortcutBindings,
  findShortcutConflict,
  formatShortcut,
  matchesChordShortcut,
  parseStoredShortcutBindings,
  serializeShortcutBindings,
  validateShortcutBinding,
} from './shortcuts'

function keyEvent(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', init)
}

describe('快捷键模型', () => {
  it('默认将双击空格和双击 S 分配给归零与设粉', () => {
    const bindings = createDefaultShortcutBindings()
    expect(bindings.tare).toEqual({ kind: 'double', code: 'Space' })
    expect(bindings.setCoffee).toEqual({ kind: 'double', code: 'KeyS' })
    expect(bindings.primaryAction).toEqual({ kind: 'chord', mods: ['mod'], code: 'Enter' })
    expect(bindings.stopAndSave).toEqual({
      kind: 'chord',
      mods: ['mod', 'shift'],
      code: 'Enter',
    })
  })

  it('只匹配完全一致的平台修饰键，额外修饰键不会命中', () => {
    const binding = { kind: 'chord' as const, mods: ['mod' as const], code: 'Enter' }
    expect(matchesChordShortcut(binding, keyEvent({ code: 'Enter', metaKey: true }), 'MacIntel')).toBe(true)
    expect(
      matchesChordShortcut(
        binding,
        keyEvent({ code: 'Enter', metaKey: true, shiftKey: true }),
        'MacIntel',
      ),
    ).toBe(false)
    expect(matchesChordShortcut(binding, keyEvent({ code: 'Enter', ctrlKey: true }), 'MacIntel')).toBe(false)
    expect(matchesChordShortcut(binding, keyEvent({ code: 'Enter', ctrlKey: true }), 'Win32')).toBe(true)
  })

  it('按平台显示键名与双击操作', () => {
    expect(formatShortcut({ kind: 'chord', mods: ['mod', 'shift'], code: 'Enter' }, 'MacIntel')).toBe(
      'Command + Shift + Enter',
    )
    expect(formatShortcut({ kind: 'chord', mods: ['mod'], code: 'Enter' }, 'Win32')).toBe('Ctrl + Enter')
    expect(formatShortcut({ kind: 'double', code: 'Space' }, 'Win32')).toBe('空格 × 2')
    expect(formatShortcut({ kind: 'double', code: 'KeyS' }, 'Win32')).toBe('S × 2')
    expect(formatShortcut({ kind: 'chord', mods: ['shift'], code: 'Slash' }, 'Win32')).toBe('?')
  })

  it('拒绝浏览器保留键、全局双击和无修饰键组合', () => {
    expect(
      validateShortcutBinding('goWeigh', { kind: 'chord', mods: ['mod'], code: 'KeyT' }).reason,
    ).toBe('reserved')
    expect(
      validateShortcutBinding('goWeigh', { kind: 'double', code: 'KeyW' }).reason,
    ).toBe('unsupported')
    expect(
      validateShortcutBinding('primaryAction', { kind: 'chord', mods: [], code: 'KeyP' }).reason,
    ).toBe('unsupported')
    expect(
      validateShortcutBinding('primaryAction', { kind: 'double', code: 'KeyP' }),
    ).toEqual({ ok: true })
  })

  it('检测语义键位冲突，并能序列化、读取和损坏回退', () => {
    const bindings = createDefaultShortcutBindings()
    expect(
      findShortcutConflict(bindings, 'goSettings', { kind: 'chord', mods: ['alt'], code: 'Digit1' }),
    ).toBe('goWeigh')

    bindings.goSettings = { kind: 'chord', mods: ['alt', 'shift'], code: 'KeyG' }
    expect(parseStoredShortcutBindings(serializeShortcutBindings(bindings))).toEqual(bindings)
    expect(parseStoredShortcutBindings('{bad json')).toEqual(createDefaultShortcutBindings())

    bindings.goSettings = { kind: 'chord', mods: ['alt'], code: 'Digit1' }
    expect(parseStoredShortcutBindings(serializeShortcutBindings(bindings))).toEqual(
      createDefaultShortcutBindings(),
    )
  })
})

describe('连续按键识别', () => {
  it('仅在时限内第二次按下同一键时触发', () => {
    const matcher = new DoublePressMatcher(600)
    expect(matcher.press('tare', 'Space', 1_000)).toBe('waiting')
    expect(matcher.press('tare', 'Space', 1_600)).toBe('fire')
    expect(matcher.press('tare', 'Space', 1_610)).toBe('blocked')
    matcher.release('Space')
    expect(matcher.press('tare', 'Space', 1_700)).toBe('waiting')
  })

  it('超时或更换按键会重新开始等待', () => {
    const matcher = new DoublePressMatcher(600)
    expect(matcher.press('tare', 'Space', 1_000)).toBe('waiting')
    expect(matcher.press('tare', 'Space', 1_601)).toBe('waiting')
    expect(matcher.press('setCoffee', 'KeyS', 1_602)).toBe('waiting')
    expect(matcher.press('setCoffee', 'KeyS', 1_700)).toBe('fire')
  })
})
