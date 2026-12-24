const mongoose = require('mongoose');




const userSchema = new mongoose.Schema({
    name: {
        type: String,
    },
    username:{
        type:String,
        required: true,
        unique: true,
        trim: true
    },
    email:{
        type:String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },
    password:{
        type:String,
    },
    image: {
        type:String,
        default: ""
    },
    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },
    friendCode: {
        type: String,
        unique: true,
        sparse: true,
        uppercase: true,
        trim: true
    },
    friends: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: "user"
        }
    ],
    friendRequestsSent: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: "user"
        }
    ],
    friendRequestsReceived: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: "user"
        }
    ],
    locationSharing: {
        enabled: {
            type: Boolean,
            default: false
        },
        lat: {
            type: Number,
            default: null
        },
        lng: {
            type: Number,
            default: null
        },
        accuracy: {
            type: Number,
            default: null
        },
        mode: {
            type: String,
            enum: ["web", "background"],
            default: "web"
        },
        updatedAt: {
            type: Date,
            default: null
        }
    }
   
},{timestamps:true})


const userModel = mongoose.model('user',userSchema)


module.exports = userModel