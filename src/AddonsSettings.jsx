import { useState } from 'react'
import { Box, Button, Dialog, Portal } from '@qg/ui/chakra'
import AddonsHome from './AddonsHome.jsx'

export default function AddonsSettings({ items, onInstalled }) {
  const bridge = window.qgDesktop?.addons
  const [open, setOpen] = useState(false)
  const installed = value => { onInstalled(value); setOpen(false) }
  return <Box as="section" className="addons-settings" mt={items?.length ? "32px" : "0"} aria-label="Add-ons">
    {items?.length > 0 ? <Button disabled={!bridge} onClick={() => setOpen(true)}>Ajouter un add-on</Button> : <span id="addons-title" className="sr-only">Add-ons</span>}
    {items?.length === 0 && <AddonsHome onInstalled={installed} installed={items ?? []} />}
    <Dialog.Root open={open} placement="center" onOpenChange={({ open }) => setOpen(open)}>
      <Portal><Dialog.Backdrop /><Dialog.Positioner><Dialog.Content className="addons-dialog" bg="qg.surface" color="qg.text" border="1px solid" borderColor="qg.line" borderRadius="12px" width="min(1100px, calc(100vw - 32px))" maxW="min(1100px, calc(100vw - 32px))" maxH="calc(100vh - 32px)" overflowY="auto" p="24px">
        <Box display="flex" alignItems="center" justifyContent="space-between" gap="16px">
          <Dialog.Title fontSize="18px">Ajouter un add-on</Dialog.Title>
          <Button variant="ghost" onClick={() => setOpen(false)} aria-label="Fermer">✕</Button>
        </Box>
        <AddonsHome onInstalled={installed} installed={items ?? []} />
      </Dialog.Content></Dialog.Positioner></Portal>
    </Dialog.Root>
  </Box>
}
