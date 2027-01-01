import fs from 'node:fs'
import path from 'node:path'

export type Store = ReturnType<typeof createStore>

/** JSON files in a folder. The server saves everything through here. */
export function createStore(folder: string) {
  const pathOf = (name: string) => path.join(folder, name)

  return {
    exists: (name: string): boolean => fs.existsSync(pathOf(name)),

    /** What is in a file. Null if there is no such file, or if it is damaged. */
    read(name: string): unknown {
      const file = pathOf(name)
      let text: string
      try {
        text = fs.readFileSync(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Can't read ${name}:`, error)
        return null
      }
      try {
        return JSON.parse(text)
      } catch {
        // Something new will be saved under this name sooner or later, so keep what can still be rescued.
        const aside = `${name}.damaged-${Date.now()}`
        console.error(`${name} is damaged. It is now called ${aside}.`)
        fs.renameSync(file, pathOf(aside))
        return null
      }
    },

    /**
     * Replaces a file. It is written under another name first, so that the old one stays whole if the server stops halfway.
     * Returns false if the disk won't take it.
     */
    write(name: string, data: unknown): boolean {
      const file = pathOf(name)
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(data), { flush: true })
        fs.renameSync(`${file}.tmp`, file)
        return true
      } catch (error) {
        console.error(`Can't save ${name}:`, error)
        return false
      }
    },
  }
}
