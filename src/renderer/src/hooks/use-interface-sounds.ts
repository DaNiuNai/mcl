import { useEffect } from 'react'
import click from '@renderer/assets/minecraft/sounds/random/click.ogg?no-inline'
import turnPage from '@renderer/assets/minecraft/sounds/item/book/open_flip1.ogg?no-inline'
import openBarrel from '@renderer/assets/minecraft/sounds/block/barrel/open1.ogg?no-inline'

export function useInterfaceSounds(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const clips = new Map<string, HTMLAudioElement>()
    function activate(event: MouseEvent): void {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      const control = event.target.closest(
        'button, [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"]'
      )
      if (
        !control ||
        control.closest(':disabled, [aria-disabled="true"], [data-disabled], [inert]')
      )
        return
      const sound = control.getAttribute('data-interface-sound')
      if (sound === 'silent') return
      const src = sound === 'open' ? openBarrel : control.matches('[role="tab"]') ? turnPage : click
      let clip = clips.get(src)
      if (!clip) {
        clip = new Audio(src)
        clip.volume = 0.2
        clips.set(src, clip)
      }
      clip.currentTime = 0
      void clip.play().catch(() => {})
    }
    document.addEventListener('click', activate, true)
    return () => {
      document.removeEventListener('click', activate, true)
      for (const clip of clips.values()) clip.pause()
    }
  }, [enabled])
}
