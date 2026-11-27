import { useEffect, useRef } from 'react'
import { ReadRequests } from '@qg/http/read-requests'

export function useReadRequests() {
  const ref = useRef(null)
  if (ref.current === null) ref.current = new ReadRequests()
  useEffect(() => {
    ref.current.open()
    return () => ref.current.close()
  }, [])
  return ref.current
}
