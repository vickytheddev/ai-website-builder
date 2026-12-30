import { User } from "../models/userModel.js"
import jwt from 'jsonwebtoken'
import { verifyFirebaseIdToken } from "../utils/verifyFirebaseToken.js"

const getCookieOptions = () => {
    const isProd = process.env.NODE_ENV === "production"
    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000
    }
}

export const googleAuth = async (req, res) => {
    try {
        const { idToken } = req.body
        if (!idToken) {
            return res.status(400).json({
                success: false,
                message: "Firebase ID token is required"
            })
        }

        const decoded = await verifyFirebaseIdToken(idToken)
        const email = decoded.email
        const name = decoded.name || (email ? email.split("@")[0] : "User")
        const avatar = decoded.picture || ""

        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Verified token does not contain an email"
            })
        }

        let user = await User.findOne({ email })
        if (!user) {
            user = await User.create({ name, email, avatar })
        }

        const token = jwt.sign({ id: user._id }, process.env.SECRET_KEY, { expiresIn: "7d" })
        res.cookie("token", token, getCookieOptions())

        return res.status(200).json(user)

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: error.message || "Authentication failed"
        })
    }
}

export const getCurrentUser = async (req, res) => {
    return res.status(200).json(req.user)
}

export const logoutUser = async (_, res) => {
    try {
        const { maxAge: _, ...clearOptions } = getCookieOptions()
        res.clearCookie("token", clearOptions)
        return res.status(200).json({ message: "User Logout Successfully" })
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        })
    }
}
