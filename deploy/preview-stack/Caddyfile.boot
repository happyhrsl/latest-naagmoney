{
	admin localhost:2019
}
:3000 {
	handle_path /bootlog/* {
		root * /data
		file_server browse
	}
	handle {
		root * /app/boot-page
		file_server
	}
}
