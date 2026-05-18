export const diagram1 = `Corporate Users → [Forward Proxy] → Internet`;

export const diagram2 = `Internet → [Reverse Proxy] → App Server 1, App Server 2, App Server 3`;

export const diagram3 = `Client → [API Gateway] → User Service, Order Service, Payment Service`;

export const diagram4 = `Client → [TLS] → Gateway (terminate) → [TLS] → Service (internal, mTLS)
                                              → Service (internal, mTLS)`;

export const diagram5 = `Mobile App → Gateway → User Profile + Recent Orders + Notifications
                        │              │               │
                    User Service   Order Service   Notif Service`;

