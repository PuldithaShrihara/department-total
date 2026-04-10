require('dotenv').config({path: 'server/.env'});
const mongoose = require('mongoose');
const Department = require('./server/models/Department');

async function checkDepts() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        const depts = await Department.find().lean();
        console.log('Departments in DB:', depts.map(d => ({id: d._id, name: d.name})));
        process.exit(0);
    } catch (e) {
        console.error(e);
        process.exit(1);
    }
}

checkDepts();
