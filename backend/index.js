import express from 'express'
import 'dotenv/config'
import connectDB from './database/db.js'
import authRoute from './routes/authRoute.js'
import websiteRoute from './routes/websiteRoute.js'
import paymentRoute from './routes/paymentRoute.js'
import cookieParser from 'cookie-parser'
import cors from 'cors'

const app = express()
const PORT = process.env.PORT || 3000

const allowedOrigins = [process.env.FRONTEND_URL, 'https://doraai-1.onrender.com'].filter(Boolean)

// middleware
app.use(express.json({ limit: '2mb' }))
app.use(cookieParser())
app.use(cors({
    origin: allowedOrigins,
    credentials: true
}))

app.get('/api/health', (_, res) => {
    res.status(200).json({ status: 'ok' })
})

app.use('/api/auth', authRoute)
app.use('/api/website', websiteRoute)
app.use('/api/payment', paymentRoute)

const startServer = async () => {
    try {
        await connectDB()
        app.listen(PORT, () => {
            console.log(`Server is listening at port : ${PORT}`)
        })
    } catch (error) {
        console.error('Failed to start server:', error.message)
        process.exit(1)
    }
}

if (process.env.NODE_ENV !== 'test') {
    startServer()
}

export default app
