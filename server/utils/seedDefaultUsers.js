const bcrypt = require('bcryptjs');
const User = require('../models/User');

/** Same accounts as createAllUsers.js plus a read-only User demo — weak passwords; dev / internal use only. */
const DEFAULT_ACCOUNTS = [
    { username: 'admin', password: 'admin123', role: 'Admin', department: null, fullName: 'Administrator' },
    { username: 'markadmin', password: 'mark123', role: 'Manager', department: 'Marketing', fullName: 'Marketing head' },
    { username: 'finadmin', password: 'fin123', role: 'Manager', department: 'Finance', fullName: 'Finance head' },
    { username: 'radadmin', password: 'rad123', role: 'Manager', department: 'R&D', fullName: 'R&D head' },
    { username: 'admadmin', password: 'adm123', role: 'Manager', department: 'Admin', fullName: 'Admin dept head' },
    { username: 'proadmin', password: 'pro123', role: 'Manager', department: 'Production', fullName: 'Production head' },
    { username: 'user', password: 'user123', role: 'User', department: 'Marketing', fullName: 'Read-only demo' }
];

async function seedDefaultUsers() {
    const summary = { created: 0, updated: 0, errors: [] };

    for (const u of DEFAULT_ACCOUNTS) {
        try {
            const hashedPassword = await bcrypt.hash(u.password, 10);
            const existing = await User.findOne({ username: u.username });

            if (existing) {
                existing.password = hashedPassword;
                existing.role = u.role;
                existing.department = u.department;
                if (u.fullName) existing.fullName = u.fullName;
                existing.status = 'Active';
                await existing.save();
                summary.updated += 1;
            } else {
                await User.create({
                    username: u.username,
                    password: hashedPassword,
                    role: u.role,
                    department: u.department,
                    fullName: u.fullName || u.username,
                    status: 'Active'
                });
                summary.created += 1;
            }
        } catch (err) {
            summary.errors.push({ username: u.username, message: err.message });
        }
    }

    return summary;
}

module.exports = { seedDefaultUsers, DEFAULT_ACCOUNTS };
