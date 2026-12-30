import express from 'express'
import { getCurrentUser, googleAuth, logoutUser } from '../controllers/authController.js'
import { isAuthenticated } from '../middlewares/isAuthenticated.js'

const router = express.Router()

router.post('/google', googleAuth)
router.get('/me', isAuthenticated, getCurrentUser)
router.get('/logout', logoutUser)

export default router