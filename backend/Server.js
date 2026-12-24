require('dotenv').config()
const app = require('./src/app')
const conectedDB = require('./src/db/db');
const { server } = require('./src/socket/socket');


conectedDB();






const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log(`Server is listening on port ${PORT}`);
});