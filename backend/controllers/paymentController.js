import razorpayInstance from "../config/razorpay.js";
import { Payment } from "../models/paymentModel.js";
import crypto from 'crypto'
import { User } from "../models/userModel.js";
import { PLANS } from "../config/plan.js";

export const createOrder = async (req, res) => {
    try {
        const { planId } = req.body;
        const plan = PLANS[planId];

        if (!plan || plan.price <= 0) {
            return res.status(400).json({ message: "Invalid or non-purchasable plan" });
        }

        const options = {
            amount: Math.round(plan.price * 100), // convert to paise
            currency: "INR",
            receipt: `receipt_${Date.now()}`,
        };

        const razorpayOrder = await razorpayInstance.orders.create(options);

        await Payment.create({
            userId: req.user._id,
            planId: plan.plan,
            amount: plan.price,
            credits: plan.credits,
            razorpayOrderId: razorpayOrder.id,
            status: "pending"
        });

        return res.json({
            ...razorpayOrder,
            key: process.env.RAZORPAY_KEY_ID
        });
    } catch (error) {
        const message = error?.error?.description || error?.message || "Failed to create Razorpay order";
        const status = error?.statusCode >= 400 && error?.statusCode < 600 ? error.statusCode : 500;
        console.error("Error in createOrder:", error);
        return res.status(status).json({ message });
    }
};

// Verify Payment
export const verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ message: "Missing payment verification details" });
        }

        const body = `${razorpay_order_id}|${razorpay_payment_id}`;
        const expectedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_SECRET)
            .update(body)
            .digest("hex");

        const expectedBuf = Buffer.from(expectedSignature, "utf8");
        const receivedBuf = Buffer.from(String(razorpay_signature), "utf8");
        if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
            return res.status(400).json({ message: "Invalid Payment Signature" });
        }

        const existingPayment = await Payment.findOne({
            razorpayOrderId: razorpay_order_id,
            userId: req.user._id
        });

        if (!existingPayment) {
            return res.status(404).json({ message: "Payment not found" });
        }

        const updatedPayment = await Payment.findOneAndUpdate(
            { _id: existingPayment._id, status: "pending" },
            {
                $set: {
                    status: "paid",
                    razorpayPaymentId: razorpay_payment_id
                }
            },
            { new: true }
        );

        if (!updatedPayment) {
            return res.json({ success: true, message: "Already processed" });
        }

        const updateUser = await User.findByIdAndUpdate(
            existingPayment.userId,
            {
                $inc: { credits: existingPayment.credits },
                $set: { plan: existingPayment.planId }
            },
            { new: true }
        );

        return res.json({
            success: true,
            message: "Payment Verified and Credit added",
            user: updateUser
        });
    } catch (error) {
        console.error("Error in verifyPayment:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};