import { Button } from '@renderer/components/ui/button'
import { useEffect, useRef, useState } from 'react'

export default function SkinPreview({
  png,
  slim
}: {
  png: string
  slim: boolean
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [back, setBack] = useState(false)
  useEffect(() => {
    let current = true
    const image = new Image()
    image.onload = () => {
      const ctx = canvas.current?.getContext('2d')
      if (!current || !ctx) return
      const width = slim && image.height === 64 ? 3 : 4
      ctx.clearRect(0, 0, 24, 36)
      ctx.imageSmoothingEnabled = false
      const draw = (
        x: number,
        y: number,
        w: number,
        h: number,
        dx: number,
        dy: number,
        flip = false
      ): void => {
        ctx.save()
        ctx.translate(dx + (flip ? w : 0), dy)
        if (flip) ctx.scale(-1, 1)
        ctx.drawImage(image, x, y, w, h, 0, 0, w, h)
        ctx.restore()
      }
      const face = back ? 16 : 0,
        body = back ? 12 : 0
      draw(8 + face, 8, 8, 8, 8, 2)
      draw(40 + face, 8, 8, 8, 8, 2)
      draw(20 + body, 20, 8, 12, 8, 10)
      const armOffset = back ? width + 4 : 0,
        legOffset = back ? 8 : 0
      const right = back ? 16 : 8 - width,
        left = back ? 8 - width : 16
      const legR = back ? 12 : 8,
        legL = back ? 8 : 12
      draw(44 + armOffset, 20, width, 12, right, 10)
      draw(4 + legOffset, 20, 4, 12, legR, 22)
      if (image.height === 32) {
        draw(44 + armOffset, 20, width, 12, left, 10, true)
        draw(4 + legOffset, 20, 4, 12, legL, 22, true)
      } else {
        draw(36 + armOffset, 52, width, 12, left, 10)
        draw(20 + legOffset, 52, 4, 12, legL, 22)
        draw(20 + body, 36, 8, 12, 8, 10)
        draw(44 + armOffset, 36, width, 12, right, 10)
        draw(52 + armOffset, 52, width, 12, left, 10)
        draw(4 + legOffset, 36, 4, 12, legR, 22)
        draw(4 + legOffset, 52, 4, 12, legL, 22)
      }
    }
    image.src = png
    return () => {
      current = false
    }
  }, [png, slim, back])
  return (
    <div className="flex flex-wrap items-center gap-2">
      <canvas
        ref={canvas}
        width={24}
        height={36}
        aria-label={back ? '角色背面预览' : '角色正面预览'}
        className="h-27 w-18 rounded bg-muted [image-rendering:pixelated]"
      />
      <Button type="button" onClick={() => setBack(!back)} variant="outline">
        {back ? '查看正面' : '查看背面'}
      </Button>
    </div>
  )
}
