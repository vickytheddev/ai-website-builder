const extractJson = async (text) => {
    if (!text || typeof text !== "string") {
        return null
    }
    const cleaned = text
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

    const openBracket = cleaned.indexOf('{')
    const closeBracket = cleaned.lastIndexOf('}')
    if (openBracket === -1 || closeBracket === -1 || closeBracket <= openBracket) {
        return null
    }
    const jsonString = cleaned.slice(openBracket, closeBracket + 1)
    try {
        return JSON.parse(jsonString)
    } catch {
        return null
    }
}

export default extractJson