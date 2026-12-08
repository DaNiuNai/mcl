import type { CSSProperties } from 'react'

type Face = 'up' | 'down' | 'north' | 'south' | 'east' | 'west'
type Block = 'bookshelf' | 'barrel' | 'lodestone' | 'crafting_table'

interface CubeModel {
  parent?: string
  textures?: Record<string, string>
  elements?: { faces: Record<Face, { texture: string }> }[]
  display?: { gui: { rotation: number[]; scale: number[] } }
}

const files = import.meta.glob<CubeModel>('../../assets/minecraft/models/block/*.json', {
  eager: true,
  import: 'default'
})
const textures = import.meta.glob<string>('../../assets/minecraft/textures/block/*.png', {
  eager: true,
  import: 'default'
})

// All four bundled inventory models inherit the same full cube and GUI camera.
function inventoryView(name: Block): {
  style: CSSProperties
  faces: { side: Face; url: string }[]
} {
  const chain: CubeModel[] = []
  let id: string | undefined = 'block/' + name
  while (id) {
    const model: CubeModel = files['../../assets/minecraft/models/' + id + '.json']
    chain.unshift(model)
    id = model.parent?.replace(/^minecraft:/, '')
  }
  const bindings: Record<string, string> = Object.assign({}, ...chain.map((m) => m.textures))
  const cube = chain.find((m) => m.elements)!.elements![0]
  const { rotation, scale } = chain.find((m) => m.display?.gui)!.display!.gui
  return {
    style: {
      '--model-tilt': -rotation[0] + 'deg',
      '--model-turn': rotation[1] + 'deg',
      '--model-scale': scale[0]
    } as CSSProperties,
    faces: (Object.keys(cube.faces) as Face[]).map((side) => {
      let texture = cube.faces[side].texture
      while (texture.startsWith('#')) texture = bindings[texture.slice(1)]
      const path = texture.replace(/^minecraft:/, '')
      return { side, url: textures['../../assets/minecraft/textures/' + path + '.png'] }
    })
  }
}

const views = {
  bookshelf: inventoryView('bookshelf'),
  barrel: inventoryView('barrel'),
  lodestone: inventoryView('lodestone'),
  crafting_table: inventoryView('crafting_table')
}

export default function InventoryBlock({ block }: { block: Block }): React.JSX.Element {
  const { style, faces } = views[block]
  return (
    <span className="inventory-model" aria-hidden="true" style={style}>
      <span className="model-cube">
        {faces.map(({ side, url }) => (
          <img
            key={side}
            className="model-face"
            data-face={side}
            src={url}
            alt=""
            draggable={false}
          />
        ))}
      </span>
    </span>
  )
}
