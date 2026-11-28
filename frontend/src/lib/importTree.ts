// Directory-tree model for the import explorer, built from the backend's flat
// ZIP inventory. Pure helpers — no React, no persistence.

import type { InventoryEntry } from "@/lib/parseMeasurements"

export type TreeNode = {
  /** Basename (folder or file name). */
  name: string
  /** Complete original relative path (never a bare basename). */
  path: string
  directory: boolean
  size: number
  type: string
  recognized: boolean
  children: TreeNode[]
}

/** Build a nested tree from the backend's flat inventory (directories + files). */
export function buildTree(inventory: InventoryEntry[]): TreeNode[] {
  const root: TreeNode[] = []
  const byPath = new Map<string, TreeNode>()
  for (const entry of inventory) {
    const clean = entry.name.replace(/\\/g, "/")
    const parts = clean.split("/").filter((p) => p.length > 0)
    if (parts.length === 0) continue
    let parentList = root
    let parentPath = ""
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i]
      const isLast = i === parts.length - 1
      const path = parentPath ? `${parentPath}/${seg}` : seg
      if (isLast) {
        const node: TreeNode = {
          name: seg,
          path,
          directory: entry.directory,
          size: entry.size,
          type: entry.type,
          recognized: entry.recognized,
          children: [],
        }
        parentList.push(node)
        byPath.set(path, node)
      } else {
        // Intermediate directory segment.
        let dir = byPath.get(path)
        if (!dir) {
          dir = {
            name: seg,
            path,
            directory: true,
            size: 0,
            type: "directory",
            recognized: false,
            children: [],
          }
          parentList.push(dir)
          byPath.set(path, dir)
        }
        parentList = dir.children
        parentPath = path
      }
    }
  }
  return root
}

/** All file (non-directory) paths under a node, depth-first. */
export function filePathsUnder(node: TreeNode): string[] {
  const out: string[] = []
  const walk = (n: TreeNode) => {
    if (!n.directory) {
      out.push(n.path)
      return
    }
    for (const c of n.children) walk(c)
  }
  walk(node)
  return out
}

/** All file paths across the whole tree. */
export function allFilePaths(roots: TreeNode[]): string[] {
  return roots.flatMap(filePathsUnder)
}
