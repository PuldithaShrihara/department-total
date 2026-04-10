const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isAdminRole, isDepartmentHeadRole, isViewOnlyRole } = require('../utils/roles');

const authMiddleware = async (req, res, next) => {
    let token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
        token = req.header('x-auth-token');
    }

    if (!token) {
        return res.status(401).json({ message: 'No token, authorization denied' });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const user = await User.findById(decoded.id).select('-password');
        if (!user) {
            return res.status(401).json({ message: 'User not found' });
        }

        if (user.status === 'Inactive') {
            return res.status(403).json({ message: 'Account is inactive' });
        }

        req.user = {
            id: user._id,
            role: user.role,
            department: user.department,
            username: user.username,
            fullName: user.fullName,
            email: user.email,
            status: user.status
        };
        next();
    } catch (err) {
        res.status(401).json({ message: 'Token is not valid' });
    }
};

const roleMiddleware = (roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ message: 'Access denied' });
        }
        next();
    };
};

/** Only system admins may manage users and global settings. */
const requireAdmin = (req, res, next) => {
    if (!isAdminRole(req.user.role)) {
        return res.status(403).json({ message: 'Admin access required' });
    }
    next();
};

// Admin: full access. Department heads: own department only. Users: no mutations.
const departmentEditMiddleware = async (req, res, next) => {
    try {
        if (isAdminRole(req.user.role)) {
            return next();
        }

        if (isViewOnlyRole(req.user.role)) {
            return res.status(403).json({
                message: 'Access denied: You have read-only access and cannot create, edit, or delete plans.'
            });
        }

        if (!isDepartmentHeadRole(req.user.role)) {
            return res.status(403).json({ message: 'Access denied' });
        }

        if (!req.user.department) {
            return res.status(403).json({
                message: 'Access denied: You have view-only access. You cannot create, edit, or delete plans.'
            });
        }

        const Department = require('../models/Department');
        const Plan = require('../models/Plan');

        let targetDepartment = null;

        if (req.body.department) {
            targetDepartment = await Department.findById(req.body.department);
            if (!targetDepartment) {
                return res.status(404).json({ message: 'Department not found' });
            }
        }

        if (req.params.id && !targetDepartment) {
            const plan = await Plan.findById(req.params.id);
            if (!plan) {
                return res.status(404).json({ message: 'Plan not found' });
            }
            targetDepartment = await Department.findById(plan.department);
            if (!targetDepartment) {
                return res.status(404).json({ message: 'Department not found' });
            }
        }

        if (targetDepartment) {
            if (req.user.department !== targetDepartment.name) {
                return res.status(403).json({
                    message: `Access denied: You can only edit plans for ${req.user.department} department`
                });
            }
        }

        next();
    } catch (err) {
        console.error('Department edit middleware error:', err);
        res.status(500).json({ message: err.message });
    }
};

module.exports = {
    authMiddleware,
    roleMiddleware,
    requireAdmin,
    departmentEditMiddleware
};
