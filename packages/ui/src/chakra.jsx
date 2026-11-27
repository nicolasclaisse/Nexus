import { useEffect } from 'react'
import { Alert, Badge, Box, Button as ChakraButton, ChakraProvider, Checkbox, Dialog, Grid, Heading as ChakraHeading, Input as ChakraInput, NativeSelect, Portal, Table, Textarea as ChakraTextarea, Text as ChakraText } from '@chakra-ui/react'
import { system } from './theme.js'

export { Box }
export { Dialog, Portal }
export { Menu } from '@chakra-ui/react'
export function Button({ variant, className = '', ...props }) {
  const names = className.split(/\s+/)
  const resolved = variant ?? (names.includes('primary') ? 'qgPrimary' : names.includes('danger') ? 'qgDanger' : 'qg')
  return <ChakraButton variant={resolved} className={className} {...props} />
}
export function Input(props) { return <ChakraInput borderStyle="solid" {...props} /> }
export function Textarea({ unstyled, ...props }) {
  if (unstyled) return <ChakraTextarea unstyled {...props} />
  return <ChakraTextarea size="sm" bg="qg.code" color="qg.text" borderStyle="solid" borderColor="qg.line" fontFamily="mono" fontSize="12.5px" resize="vertical" {...props} />
}
export function Select({ children, disabled, size = 'sm', ...props }) {
  return <NativeSelect.Root size={size} disabled={disabled}>
    <NativeSelect.Field bg="qg.code" color="qg.text" borderStyle="solid" borderColor="qg.line" {...props}>{children}</NativeSelect.Field>
    <NativeSelect.Indicator />
  </NativeSelect.Root>
}
export function DataTable(props) { return <Table.Root native size="sm" {...props} /> }
export function Section(props) { return <Box as="section" {...props} /> }
export function Text(props) { return <ChakraText m="0" {...props} /> }
export function Heading(props) { return <ChakraHeading m="0" {...props} /> }

export function QgProvider({ children }) {
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const root = document.documentElement
    const sync = () => { root.classList.toggle('dark', query.matches); root.classList.toggle('light', !query.matches) }
    sync(); query.addEventListener('change', sync)
    return () => { query.removeEventListener('change', sync); root.classList.remove('dark', 'light') }
  }, [])
  return <ChakraProvider value={system}>{children}</ChakraProvider>
}

export function ModuleLayout({ sidebar, children }) {
  return <AppShell><AppSidebar>{sidebar}</AppSidebar><AppMain><Document maxW="1200px">{children}</Document></AppMain></AppShell>
}
// Apps own their state/API; this frame works equally in the hub and standalone.
export function AppShell({ children, sidebarWidth = '240px' }) {
  return <Grid h="100%" minH="0" minW="0" fontSize="13px" lineHeight="1.55" templateColumns={{ base: 'minmax(0, 1fr)', lg: `${sidebarWidth} minmax(0, 1fr)` }}
    templateRows={{ base: 'auto minmax(0, 1fr)', lg: '100%' }}>{children}</Grid>
}
export function AppSidebar({ className = '', ...props }) {
  return <Box as="aside" className={`sidebar ${className}`} bg="qg.surface" display="flex" flexDirection="column"
    minW="0" minH="0" maxH={{ base: '280px', lg: 'none' }} borderStyle="solid" borderWidth="0"
    borderRightWidth={{ base: '0', lg: '1px' }} borderBottomWidth={{ base: '1px', lg: '0' }} borderColor="qg.line" {...props} />
}
export function AppMain({ className = '', ...props }) { return <Box as="main" className={`main ${className}`} minW="0" minH="0" overflowY="auto" {...props} /> }
export function SidebarControls(props) { return <Box className="sidebar-head" {...props} /> }
export function Document(props) { return <Box className="doc" {...props} /> }
// Shared building blocks for settings embedded in an add-on or shown in a dialog.
export function SettingsLayout({ children, className = '', ...props }) { return <Box as="section" className={`nexus-settings ${className}`} {...props}>{children}</Box> }
export function SettingsHeading({ children, ...props }) { return <ChakraHeading as="h2" className="nexus-settings-title" {...props}>{children}</ChakraHeading> }
export function SettingsField({ label, htmlFor, children, hint }) {
  return <div className="nexus-settings-field"><label htmlFor={htmlFor}>{label}</label>{children}{hint && <p className="nexus-settings-hint">{hint}</p>}</div>
}
export function SettingsActions(props) { return <Box className="nexus-settings-actions" {...props} /> }
export function SettingsToolbar(props) { return <Box className="nexus-settings-toolbar" {...props} /> }
export function SettingsButton({ label = 'Réglages', ...props }) {
  return <button type="button" className="nexus-settings-trigger" aria-label={label} title={label} {...props}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 3 1-1h4l1 3 3 1 3-1 2 4-2 2v3l2 2-2 4-3-1-3 1-1 2h-4l-1-2-3-1-2 1-2-4 2-2v-3L2 9l2-4 2 1 3-1z"/><circle cx="12" cy="12" r="3"/></svg></button>
}
export function SettingsDialog({ open, onOpenChange, title, children, busy = false }) {
  return <Dialog.Root open={open} placement="center" closeOnEscape={!busy} closeOnInteractOutside={!busy} onOpenChange={({ open: next }) => { if (!busy) onOpenChange(next) }}>
    <Portal><Dialog.Backdrop /><Dialog.Positioner><Dialog.Content className="nexus-settings-dialog" w="min(800px, calc(100vw - 32px))" maxW="none" maxH="min(85vh, 900px)" p="0" overflow="hidden" bg="qg.surface" color="qg.text" border="1px solid" borderColor="qg.line" borderRadius="12px">
      <div className="nexus-settings-dialog-header"><Dialog.Title asChild><h2 className="nexus-settings-dialog-title">{title}</h2></Dialog.Title><button className="nexus-settings-close" type="button" disabled={busy} aria-label="Fermer les réglages" onClick={() => onOpenChange(false)}>×</button></div>
      <div className="nexus-settings-dialog-body">{children}</div>
    </Dialog.Content></Dialog.Positioner></Portal>
  </Dialog.Root>
}
export function SidebarHeader({ title, subtitle, meta, actions }) {
  return <Box p="16px" borderBottom="1px solid" borderColor="qg.line">
    <Box display="flex" alignItems="baseline" gap="8px"><Text fontSize="15px" fontWeight="700">{title}</Text>
      {meta && <Text fontSize="11px" color="qg.faint">{meta}</Text>}{actions}</Box>
    {subtitle && <Text mt="10px" fontSize="11px" lineHeight="1.45" color="qg.faint">{subtitle}</Text>}
  </Box>
}
export function SidebarGroup({ title, children }) {
  return <Box flex="1" minH="0" overflowY="auto" p="8px">
    <Text px="8px" pt="14px" pb="6px" fontSize="10px" textTransform="uppercase" letterSpacing=".13em" fontWeight="700" color="qg.faint">{title}</Text>
    {children}
  </Box>
}
export function SidebarItem({ active, children, 'aria-current': current, ...props }) {
  active = active ?? current
  return <Button variant="ghost" display="block" h="auto" w="100%" whiteSpace="normal" textAlign="left" px="10px" py="8px"
    color="qg.text" bg={active ? 'color-mix(in srgb, var(--accent) 18%, transparent)' : 'transparent'}
    boxShadow={active ? 'inset 2px 0 0 var(--accent)' : undefined} aria-current={active}
    _hover={{ bg: active ? 'color-mix(in srgb, var(--accent) 22%, transparent)' : 'qg.panel' }} {...props}>{children}</Button>
}
// Shared navigation rows for module sidebars and nested lists.
export function NavigationList(props) {
  return <Box flex="1" minH="0" overflowY="auto" p="8px" pb="24px" {...props} />
}
export function NavigationGroup({ label, count, children }) {
  return <Box as="section" aria-label={label}>
    <Box display="flex" alignItems="center" justifyContent="space-between" px="8px" pt="14px" pb="6px"
      fontSize="10px" textTransform="uppercase" letterSpacing=".13em" fontWeight="700" color="qg.faint">
      <span>{label}</span>{count != null && <Box as="span" letterSpacing="0" fontVariantNumeric="tabular-nums">{count}</Box>}
    </Box>
    {children}
  </Box>
}
export function NavigationItem({ label, description, ...props }) {
  return <SidebarItem unstyled border="0" borderRadius="7px" fontFamily="inherit" fontWeight="500" fontSize="13px" lineHeight="1.4" cursor="pointer"
    _focusVisible={{ outline: '2px solid', outlineColor: 'qg.info', outlineOffset: '-2px' }}
    _disabled={{ opacity: .45, cursor: 'default' }} {...props}>
    <Box as="span" display="block" overflowWrap="anywhere">{label}</Box>
    {description != null && <Box as="span" display="block" mt="3px" fontSize="10.5px" fontWeight="400" color="qg.faint" overflowWrap="anywhere">{description}</Box>}
  </SidebarItem>
}
export function SelectionButton({ 'aria-pressed': pressed, ...props }) {
  return <Button variant={pressed ? 'qgPrimary' : 'qg'} aria-pressed={pressed} {...props} />
}
export function StatusBadge({ tone, className = '', children, ...props }) {
  tone ??= /\bchip-ok\b/.test(className) ? 'ok' : /\bchip-bad\b/.test(className) ? 'bad' : /\bchip-warn\b/.test(className) ? 'warn' : 'neutral'
  const colors = { ok: 'qg.ok', bad: 'qg.warn', warn: 'qg.wait', neutral: 'qg.faint' }
  return <Badge variant="outline" color={colors[tone]} bg="transparent" border="1px solid currentColor" boxShadow="none" fontWeight="400" fontSize="11px" className={className} {...props}>{children}</Badge>
}
export function Panel({ title, children, ...props }) {
  return <Box as="section" border="1px solid" borderColor="qg.line" bg="qg.surface" borderRadius="lg" p={{ base: '16px', md: '20px' }} mt="24px" {...props}>
    {title && <Heading as="h2" fontSize="15px" fontWeight="600" mb="16px">{title}</Heading>}{children}
  </Box>
}
export function Notice({ children, status = 'error', ...props }) {
  return <Alert.Root status={status} borderRadius="md" size="sm" my="12px" {...props}>
    <Alert.Indicator /><Alert.Content><Alert.Description overflowWrap="anywhere">{children}</Alert.Description></Alert.Content>
  </Alert.Root>
}
export function QgCheckbox({ children, ...props }) {
  return <Checkbox.Root colorPalette="purple" display="flex" alignItems="flex-start" gap="9px" {...props}>
    <Checkbox.HiddenInput /><Checkbox.Control mt="2px" flexShrink="0" borderStyle="solid"><Checkbox.Indicator /></Checkbox.Control>
    <Checkbox.Label fontSize="12.5px" lineHeight="1.55">{children}</Checkbox.Label>
  </Checkbox.Root>
}
export function DocumentPreview({ children }) {
  return <Box as="pre" whiteSpace="pre-wrap" overflowWrap="anywhere" fontFamily="mono" fontSize="12px" lineHeight="1.8" p="16px" my="16px"
    bg="qg.code" border="1px solid" borderColor="qg.line" borderRadius="md" maxH="600px" overflow="auto">{children}</Box>
}
