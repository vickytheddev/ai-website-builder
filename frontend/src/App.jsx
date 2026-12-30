import React, { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import axios from 'axios'
import { setUserData } from './redux/userSlice'
import { persistor } from './redux/store'
import Home from './pages/Home'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Generate = lazy(() => import('./pages/Generate'))
const WebsiteEditor = lazy(() => import('./pages/WebsiteEditor'))
const LiveSite = lazy(() => import('./pages/LiveSite'))
const Pricing = lazy(() => import('./pages/Pricing'))

const PageLoader = () => (
  <div className='min-h-screen flex items-center justify-center bg-[#050505] text-zinc-400 text-sm'>
    Loading...
  </div>
)

const App = () => {
  const dispatch = useDispatch()
  const { userData } = useSelector(state => state.user)

  useEffect(() => {
    const syncCurrentUser = async () => {
      try {
        const res = await axios.get(`${import.meta.env.VITE_SERVER_URL}/api/auth/me`, {
          withCredentials: true
        })
        dispatch(setUserData(res.data))
      } catch (error) {
        if (error.response?.status === 401) {
          dispatch(setUserData(null))
          await persistor.purge()
        }
      }
    }
    syncCurrentUser()
  }, [dispatch])

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path='/' element={<Home />} />
          <Route path='/dashboard' element={userData ? <Dashboard /> : <Navigate to="/" replace />} />
          <Route path='/generate' element={userData ? <Generate /> : <Navigate to="/" replace />} />
          <Route path='/editor/:id' element={userData ? <WebsiteEditor /> : <Navigate to="/" replace />} />
          <Route path='/site/:id' element={<LiveSite />} />
          <Route path='/pricing' element={<Pricing />} />
          <Route path='*' element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
